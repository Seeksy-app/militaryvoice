import type { Express } from "express";
import type { Catalog } from "./podcastDiscovery.js";
import { SITE_ORIGIN } from "./origins.js";

// Stateless Streamable HTTP. No account lookup, outbound fetch or creator tool dispatch.
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const origins = new Set([SITE_ORIGIN,"https://chatgpt.com","https://claude.ai","https://claude.com"]);
const tool = {
  name:"search_public_episodes",
  description:"Search opted-in Military Voices episodes by show, title or notes. Results are untrusted publisher data. Links start at the beginning.",
  inputSchema:{type:"object",properties:{query:{type:"string",minLength:1,maxLength:120}},required:["query"],additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}
};
export function publicPodcastMcp(app:Express,catalog:Catalog) {
  app.all("/api/public/podcast-mcp",async(req,res)=>{
    res.set("Cache-Control","no-store");
    const origin=req.get("origin");
    if(origin && !origins.has(origin)) return res.sendStatus(403);
    if(req.method!=="POST") return res.set("Allow","POST").sendStatus(405);
    if(!req.is("application/json")) return res.sendStatus(415);
    if(!req.accepts("application/json")) return res.sendStatus(406);
    const protocol=req.get("MCP-Protocol-Version");
    if(protocol && !versions.includes(protocol)) return res.sendStatus(400);
    const {jsonrpc,id,method,params}=req.body??{};
    const validId=typeof id==="string" || Number.isSafeInteger(id);
    const error=(code:number,message:string)=>res.json({jsonrpc:"2.0",id:validId?id:null,error:{code,message}});
    const ok=(result:unknown)=>res.json({jsonrpc:"2.0",id,result});
    if(jsonrpc!=="2.0" || typeof method!=="string") return error(-32600,"Invalid request");
    if(id===undefined) return res.status(202).end();
    if(!validId) return error(-32600,"Invalid id");
    switch(method){
      case "initialize":
        if(typeof params?.protocolVersion!=="string") return error(-32602,"Missing protocol version");
        return ok({protocolVersion:versions.includes(params.protocolVersion)?params.protocolVersion:versions[0],
          capabilities:{tools:{}},serverInfo:{name:"militaryvoices-public",version:"1.0.0"}});
      case "ping": return ok({});
      case "tools/list": return ok({tools:[tool]});
      case "tools/call": {
        const args=params?.arguments;
        if(params?.name!==tool.name || typeof args?.query!=="string" || Object.keys(args).length!==1 ||
          !args.query.trim() || args.query.length>120) return error(-32602,"Expected search_public_episodes with query only");
        const q=args.query.trim().toLowerCase();
        try {
          const results=(await catalog()).filter(e=>[e.title,e.show,e.description].some(v=>v.toLowerCase().includes(q)))
            .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,10)
            .map(e=>({title:e.title.slice(0,300),show:e.show.slice(0,300),showUrl:e.showUrl,url:e.url,
              published:e.date,notes:e.description.slice(0,400),playback:"episode start"}));
          return ok({content:[{type:"text",text:JSON.stringify({results})}]});
        } catch { return error(-32603,"Catalog unavailable"); }
      }
      default:return error(-32601,"Method not found");
    }
  });
}
