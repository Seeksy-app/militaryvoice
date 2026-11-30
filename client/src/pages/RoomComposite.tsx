import { useCallback, useMemo, useRef } from "react";
import { RoomPicture } from "@/components/RoomStage";

// The Room, as the recorder films it.
//
// LiveKit's egress loads this page in a headless browser and captures what it sees, so this is
// literally what the Library recording and every stream destination receives. It is the same
// picture the room shows (RoomPicture): the look from Podcasting, the scene, banner and clip from
// the room's metadata, and only people with stage = "on". Anyone backstage is never rendered, so
// their audio is never played here and never reaches the recording.
//
// The address is /room/composite/<key>: the key lets this page read the room's look without a
// login (it is in the path, because LiveKit adds url and token to the query itself).
//
// Contract with the recorder: log START_RECORDING once we're ready to be filmed, and
// END_RECORDING when it's over.

export default function RoomComposite({ k }: { k: string }) {
  (window as unknown as { __mvBroadcast?: boolean }).__mvBroadcast = true;
  // LiveKit adds url and token to whatever query is already there; if it ever joins them with a second "?" instead of
  // "&", read that "?" as "&" so url, token and clean all still come through.
  const params = useMemo(() => new URLSearchParams(window.location.search.replace(/(?!^)\?/g, "&")), []);
  const url = params.get("url");
  const token = params.get("token");
  // Record clean (Andrew, 30 Nov: "yes"): the recorder films ?clean=1 and never burns captions in, so clips made from
  // the recording don't carry them twice. The stream to YouTube and Facebook has no clean and keeps them when on.
  const clean = /^(1|true)$/i.test(params.get("clean") ?? "");

  const started = useRef(false);
  const onState = useCallback(({ connected, failed }: { connected: boolean; failed: boolean }) => {
    if (started.current || !(connected || failed)) return;
    started.current = true;
    if (failed) {
      console.log("START_RECORDING");
      console.log("END_RECORDING");
      return;
    }
    // The name tags' font must be in before the first frame is filmed (never more than 3 s).
    void Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 3000))]).then(() => console.log("START_RECORDING"));
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#04102b]">
      {/* Headless Chrome has no speakers to protect, so this is the one place audio must flow. */}
      <RoomPicture url={url} token={token} lookKey={k} muted={false} forRecording clean={clean} onState={onState} />
    </div>
  );
}
