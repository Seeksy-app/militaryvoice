import { useToast } from "@/hooks/use-toast";
import { useIsHost } from "@/lib/cohost";
import { useSetups } from "./Setups";
import type { RoomKit } from "./look";

/**
 * "Add to all studios" (Andrew, 25 Dec): media belongs to one studio, so this puts a file on every saved studio's list.
 * `can`: only for the host, and only when there's another studio to add it to.
 */
export function useAllStudios(kit: RoomKit) {
  const host = useIsHost();
  const { toast } = useToast();
  const q = useSetups(null, host);
  // Their studios under any show, less the one that's open if it's among them.
  const others = (q.data?.studioCount ?? 0) - (q.data?.setups.some((s) => s.active && !s.auto) ? 1 : 0);
  const can = host && others > 0;
  const add = async (id: string) => {
    try {
      const r = await kit.toAllStudios(id);
      if (r.full) toast({ title: "Some studios are full", description: `It didn't fit in ${r.full} of your ${r.studios} studios. Make room there, then try again.` });
      else toast({ title: r.added ? "Added to all your studios" : "It's already in all your studios" });
    } catch (e) { toast({ title: "Couldn't add it to your other studios", description: (e as Error).message, variant: "destructive" }); }
  };
  return { can, add };
}
