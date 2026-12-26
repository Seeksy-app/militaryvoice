import express from "express";
import assert from "node:assert/strict";
import test from "node:test";
import { approved,candidate,publicPages } from "./podcastDiscovery.js";
import type { HostedEpisodeRow,HostedShowRow } from "../shared/schema.js";
const s={id:1,email:"private@example.org",title:"Service Stories",slug:"service-stories"} as HostedShowRow;
const e={id:7,showId:1,status:"published",publishedAt:"2025-01-01",audioKey:"secret",title:"Coming home",description:"Life after service </script><script>alert(1)</script>",notesFormat:"text"} as HostedEpisodeRow;
const version=candidate(s,e)!.version;
test("only current grants for published hosted audio",()=>{
  for(const change of [{status:"draft"},{status:"unlisted"},{status:"private"},{publishedAt:"2099-01-01"},{audioKey:""},{audioUrl:"external"},{description:"changed"},{showId:2}])
    assert.deepEqual(approved(s,{...e,...change},version),[]);
  for(const change of [{archivedAt:"now"},{newFeedUrl:"redirect"},{email:"other"},{importedFrom:"rss"}])
    assert.deepEqual(approved({...s,...change},e,version),[]);
});
test("anonymous HTML, canonical, fresh sitemap and withdrawal",async t=>{
  let grant=version;
  const app=express();
  publicPages(app,async()=>approved(s,e,grant));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.close()});
  await new Promise(r=>server.once("listening",r));
  const base="http://127.0.0.1:"+(server.address() as any).port;
  const path="/podcast/service-stories/episodes/7";
  const html=await (await fetch(base+path)).text();
  assert.ok(html.includes('rel="canonical" href="https://www.militaryvoices.io'+path+'"'));
  assert.match(html,/PodcastSeries/); assert.match(html,/PodcastEpisode/);
  assert.match(html,/militaryvoices.ai\/e\/7.mp3/);
  assert.doesNotMatch(html,/secret|private@|<script>alert/);
  assert.equal((await fetch(base+path+"0")).status,404);
  const map=async()=> (await fetch(base+"/sitemap-podcast.xml")).text();
  assert.ok((await map()).includes(path));
  grant="";
  assert.equal((await fetch(base+path)).status,404);
  assert.ok(!(await map()).includes(path));
});
