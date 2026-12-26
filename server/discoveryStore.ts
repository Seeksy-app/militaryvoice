import { and, eq, sql } from "drizzle-orm";
import { db } from "./storage.js";
import { hostedEpisodes as episodes, hostedShows as shows, siteSettings as settings } from "../shared/schema.js";
import { approved, candidate } from "./podcastDiscovery.js";
import type { Express, RequestHandler, Request } from "express";
import { SITE_ORIGIN } from "./origins.js";

const match = eq(settings.key,sql`'ai-public:' || ${episodes.id}::text`);
export async function catalog(id?:number) {
  const rows=await db.select({s:shows,e:episodes,value:settings.value}).from(settings)
    .innerJoin(episodes,match).innerJoin(shows,eq(shows.id,episodes.showId))
    .where(and(eq(episodes.status,"published"),id ? eq(episodes.id,id):undefined));
  return rows.flatMap(({s,e,value})=>approved(s,e,value));
}
export function controls(app:Express, auth:RequestHandler, email:(req:Request)=>string) {
  const path="/api/host/hosting/shows/:id/visibility";
  const owned=(req:Request)=>db.select({s:shows,e:episodes,value:settings.value}).from(shows)
    .innerJoin(episodes,eq(shows.id,episodes.showId)).leftJoin(settings,match)
    .where(and(eq(shows.email,email(req)),eq(shows.id,Number(req.params.id))));
  app.get(path,auth,async(req,res)=>{
    res.set("Cache-Control","no-store");
    res.json((await owned(req)).map(({s,e,value})=>{
      const c=candidate(s,e);
      return {id:e.id,title:e.title,version:c?.version,url:c?.item.url,enabled:!!value && value===c?.version,grant:!!value};
    }));
  });
  app.post(path,auth,async(req,res)=>{
    if(!req.is("application/json") || (req.get("origin") && req.get("origin")!==SITE_ORIGIN))
      return res.sendStatus(403);
    const row=(await owned(req)).find(r=>r.e.id===req.body?.id);
    if(!row) return res.sendStatus(404);
    const key="ai-public:"+row.e.id;
    if(req.body.enable===false) await db.delete(settings).where(eq(settings.key,key));
    else {
      const value=candidate(row.s,row.e)?.version;
      if(!value || req.body.enable!==true || value!==req.body.version) return res.sendStatus(409);
      await db.insert(settings).values({key,value}).onConflictDoUpdate({target:settings.key,set:{value}});
    }
    res.sendStatus(204);
  });
}
