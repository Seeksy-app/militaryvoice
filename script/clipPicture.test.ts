import test from "node:test";
import assert from "node:assert/strict";
import { PICTURE_KEY, pictureLook, pictureMoments, picturesFor, type SavedPicture } from "../shared/clipPicture.js";

const clip = { id: 7, title: "Hold the line", subtitle: "A show", startSec: 100, endSec: 130, captionStyle: "", editLayout: "", transcript: "words", url: "w.mp4", verticalUrl: "v.mp4", squareUrl: "" };
const K = (n: number) => `show-assets/1766500000000-0123456789a${n}-clip-vertical.jpg`;
const row = (x: Partial<SavedPicture> = {}): SavedPicture => ({ clipId: 7, shape: "vertical", by: "host", key: K(1), at: "[4.2]", startSec: 100, look: pictureLook(clip), top: 0, split: "null", ...x });
const get = (c: typeof clip, rows: SavedPicture[]) => picturesFor(c, rows, pictureLook(c));

test("no picture yet: posterKeys is {}, never missing", () => assert.deepEqual(get(clip, []), { poster: null, posterKeys: {} }));

test("theirs wins over ours, and ours comes back when theirs goes", () => {
  const ours = row({ by: "auto", key: K(2), at: "[1,2]", top: 0.2, split: '{"axis":"y","at":0.6}' });
  const both = get(clip, [ours, row()]);
  assert.equal(both.posterKeys.vertical, K(1)); assert.equal(both.poster?.by, "host");
  assert.deepEqual(both.poster?.vertical?.split, { axis: "y", at: 0.6 }, "where the people meet still comes with theirs");
  const back = get(clip, [ours]);
  assert.equal(back.posterKeys.vertical, K(2)); assert.equal(back.poster?.by, "auto");
});

test("a new title, new captions or a trim drops the picture and keeps the moment", () => {
  for (const edit of [{ title: "New" }, { subtitle: "New" }, { captionStyle: '{"scale":1.4}' }, { transcript: "fixed words" }, { editLayout: "side" }]) {
    const r = get({ ...clip, ...edit }, [row()]);
    assert.deepEqual(r.posterKeys, {}); assert.deepEqual(r.poster?.changed, ["vertical"]);
    assert.deepEqual(r.poster?.vertical, { key: "", at: [4.2] });
  }
  const kept = get({ ...clip, startSec: 102 }, [row()]).poster;
  assert.deepEqual(kept?.vertical?.at, [2.2], "the same moment, from the new start"); assert.equal(kept?.cut, undefined);
  for (const trim of [{ startSec: 110 }, { endSec: 104 }]) {
    const gone = get({ ...clip, ...trim }, [row()]).poster;
    assert.deepEqual(gone?.vertical?.at, [], "trimmed away"); assert.deepEqual(gone?.cut, ["vertical"], "and the page is told");
  }
  const t = { ...clip, startSec: 110 }, r = get(t, [row(), row({ by: "auto", key: K(3), at: "[1]", look: pictureLook(t) })]);
  assert.equal(r.posterKeys.vertical, K(3)); assert.deepEqual(r.poster?.vertical?.at, [1]); assert.deepEqual(r.poster?.cut, ["vertical"], "ours shows instead");
  assert.deepEqual(get({ ...clip, startSec: 90 }, [row()]).poster?.vertical?.at, [14.2]);
});

test("after an edit, our own fresh pick shows", () => {
  const c = { ...clip, title: "New" };
  const r = get(c, [row(), row({ by: "auto", key: K(3), look: pictureLook(c) })]);
  assert.equal(r.posterKeys.vertical, K(3)); assert.deepEqual(r.poster?.changed, ["vertical"]); assert.deepEqual(r.poster?.vertical?.at, [4.2]);
});

test("adding music (new files) keeps the picture; a shape that's gone doesn't show one", () => {
  assert.equal(get({ ...clip, verticalUrl: "v-music.mp4", url: "w-music.mp4" }, [row()]).posterKeys.vertical, K(1));
  assert.deepEqual(get(clip, [row({ shape: "square" })]), { poster: null, posterKeys: {} });
  assert.deepEqual(get(clip, [row({ clipId: 8 })]).posterKeys, {});
});

test("moments and keys", () => {
  assert.deepEqual(pictureMoments([1.234, 30], clip), [1.23, 30]);
  assert.deepEqual(pictureMoments([1, 2, 3], clip), [1, 2, 3]);
  for (const bad of [null, [], [1, 2, 3, 4], ["1"], [-1], [NaN], [99], [null]]) assert.equal(pictureMoments(bad, clip), null);
  assert.ok(PICTURE_KEY.test(K(1)));
  for (const bad of ["show-assets/x.jpg", "clean/1766500000000-0123456789ab-a.jpg", "show-assets/1766500000000-0123456789ab-a.mp4", "show-assets/1766500000000-0123456789ab-../a.jpg", ""]) assert.ok(!PICTURE_KEY.test(bad), bad);
});
