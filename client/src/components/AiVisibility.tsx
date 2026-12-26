import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

type Row={id:number,title:string,version?:string,url?:string,enabled:boolean,grant:boolean};
export function AiVisibility({showId}:{showId:number}) {
  const path="/api/host/hosting/shows/"+showId+"/visibility";
  const q=useQuery<Row[]>({queryKey:[path],queryFn:async()=> (await apiRequest("GET",path)).json(),staleTime:0});
  const save=useMutation({mutationFn:async(row:Row)=>{
    await apiRequest("POST",path,{id:row.id,enable:!row.grant,version:row.version});
  },onSettled:async()=>{await q.refetch()}});
  return <details className="rounded-2xl border bg-card p-4" data-testid="ai-visibility">
    <summary className="cursor-pointer font-bold">AI Visibility</summary>
    <p className="my-2 text-sm">Public search and AI tools can link to approved episodes. Indexing and referrals are unverified. Other services may keep cached copies.</p>
    <p className="text-sm text-muted-foreground">Requires an active original show, published hosted audio, titles and plain-text notes. Changes may require approval again.</p>
    {(q.isError || save.isError) && <p role="alert">Could not verify visibility. Refresh and try again.</p>}
    {q.isLoading && "Checking episodes…"}
    {q.data?.length===0 && "No episodes yet."}
    {q.data?.map(r=><div key={r.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
      <div className="min-w-0 break-words"><strong>{r.title||"Untitled"}</strong><br/>
        {r.enabled ? <a className="underline" href={r.url}>View public episode</a> : r.grant ? "Approval inactive" : r.version ? "Eligible · Off" : "Requirements unmet · Off"}</div>
      {(r.version||r.grant) && <button type="button" className="rounded-lg border px-3 py-2 font-semibold" disabled={save.isPending || q.isFetching}
        onClick={()=>{if(r.grant || window.confirm("I confirm I own or license this public episode and authorize its show name, title, notes and playback link for public search and MCP discovery: "+r.title)) save.mutate(r)}}>
        {r.grant?"Withdraw approval":"Review & approve"}</button>}
    </div>)}
  </details>;
}
