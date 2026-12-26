import { createHash } from "node:crypto";
import type { Express } from "express";
import type { HostedShowRow, HostedEpisodeRow } from "../shared/schema.js";
import { SITE_ORIGIN, FEED_ORIGIN } from "./origins.js";

export function candidate(s: HostedShowRow, e: HostedEpisodeRow) {
  if (s.id !== e.showId || !s.email || s.archivedAt || s.newFeedUrl || s.importedFrom ||
      !/^[a-z0-9-]+$/.test(s.slug) || !s.title.trim() || !e.title.trim() ||
      !e.description.trim() || e.notesFormat !== "text" || !e.audioKey || e.audioUrl ||
      e.status !== "published" || !(Date.parse(e.publishedAt) <= Date.now())) return null;
  const showUrl = SITE_ORIGIN + "/podcast/" + s.slug;
  const item = { id:e.id, show:s.title, showUrl, title:e.title, description:e.description,
    date:e.publishedAt, url:showUrl+"/episodes/"+e.id, audio:FEED_ORIGIN+"/e/"+e.id+".mp3" };
  const version = createHash("sha256").update(JSON.stringify([s.email,s.id,e.audioKey,item])).digest("hex");
  return { item, version };
}
export type Item = NonNullable<ReturnType<typeof candidate>>["item"];
export function approved(s: HostedShowRow,e: HostedEpisodeRow,value:string) {
  const c=candidate(s,e);
  return c && c.version===value ? [c.item] : [];
}
const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export type Catalog = (id?:number)=>Promise<Item[]>;
export function publicPages(app:Express, catalog:Catalog) {
  app.get("/sitemap-podcast.xml",async (_,res)=>{
    res.set("Cache-Control","no-store");
    const urls=new Set((await catalog()).flatMap(e=>[e.showUrl,e.url]));
    res.type("application/xml").send('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+
      Array.from(urls).map(u=>'<url><loc>'+escape(u)+'</loc></url>').join("")+'</urlset>');
  });
  app.get("/podcast/:slug/episodes/:id",async (req,res)=>{
    res.set("Cache-Control","no-store");
    const id=Number(req.params.id);
    const e=Number.isSafeInteger(id) && id>0 && id<=2147483647 && String(id)===req.params.id
      ? (await catalog(id)).find(x=>x.url===SITE_ORIGIN+req.path) : null;
    if(!e) return res.status(404).end();
    const data={"@context":"https://schema.org","@type":"PodcastEpisode",name:e.title,url:e.url,
      datePublished:e.date,description:e.description,partOfSeries:{"@type":"PodcastSeries",name:e.show,url:e.showUrl}};
    res.type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(e.title)} · ${escape(e.show)}</title><link rel="canonical" href="${escape(e.url)}">
<meta name="description" content="${escape(e.description.slice(0,240))}">
<script type="application/ld+json">${JSON.stringify(data).replaceAll("<","\\u003c")}</script>
<style>body{margin:0;background:#f6f8fb;color:#132944;font:18px/1.6 system-ui}main{max-width:42rem;margin:8vh auto;padding:24px;overflow-wrap:anywhere}a{color:#155c85}h1{line-height:1.15;border-top:4px solid #efa621;padding-top:24px}audio{width:100%}p{white-space:pre-wrap}</style>
<main><a href="${escape(e.showUrl)}">${escape(e.show)}</a><h1>${escape(e.title)}</h1>
<time>${escape(e.date.slice(0,10))}</time><h2>Listen</h2><audio controls preload="none" src="${escape(e.audio)}"></audio>
<p>${escape(e.description)}</p></main></html>`);
  });
}
