import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { publicPodcastMcp } from "./publicPodcastMcp.js";

test("public Streamable HTTP, origin and tool isolation",async t=>{
  const app=express();
  app.use(express.json());
  let withdrawn=false;
  const item={id:1,title:"Service",show:"Stories",date:"2026-01-01",description:"Veterans",audio:"hidden",url:"https://example.org/episode",showUrl:"https://example.org/show"};
  publicPodcastMcp(app,async()=>withdrawn?[]:[item]);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.close()});
  await new Promise(r=>server.once("listening",r));
  const url="http://127.0.0.1:"+(server.address() as any).port+"/api/public/podcast-mcp";
  const rpc=(method:string,params={},headers={},id:number|null=1)=>fetch(url,{method:"POST",
    headers:{"Content-Type":"application/json",Accept:"application/json, text/event-stream",...headers},
    body:JSON.stringify({id:id??undefined,jsonrpc:"2.0",method,params})});
  assert.equal((await fetch(url)).status,405);
  assert.equal((await rpc("ping",{},{Origin:"https://evil.example"})).status,403);
  assert.equal((await rpc("ping",{},{"MCP-Protocol-Version":"invalid"})).status,400);
  assert.equal((await (await rpc("initialize",{protocolVersion:"2025-06-18"})).json()).result.protocolVersion,"2025-06-18");
  assert.equal((await rpc("notifications/initialized",{},{},null)).status,202);
  const [tool]= (await (await rpc("tools/list")).json()).result.tools;
  assert.equal(tool.name,"search_public_episodes");
  const call=async(name:string,args:object)=>(await rpc("tools/call",{name,arguments:args},{Authorization:"Bearer ignored"})).json();
  assert.equal((await call("my_shows",{})).error.code,-32602);
  assert.equal((await call(tool.name,{query:"service",private:true})).error.code,-32602);
  const find=async()=>JSON.parse((await call(tool.name,{query:"veterans"})).result.content[0].text).results;
  const [hit]=await find();
  assert.equal(hit.url,item.url);assert.equal(hit.showUrl,item.showUrl);assert.equal(hit.audio,undefined);
  withdrawn=true;
  assert.deepEqual(await find(),[]);
});
