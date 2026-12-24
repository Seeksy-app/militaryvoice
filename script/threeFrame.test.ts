// Three people in a clip (Andrew, 24 Dec 2026): found when there really are three, all three heads whole, and never a guess.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { captionSpot, findPair, findThree, landsAt, lands, panelsFor, sameThree, setThree, threeFor, type Box } from "../agent/pairFrame.js";
import { studio, small, SKIN, HAIR, ROOM, CLOTHES, type Drawn } from "./madeUpPeople.js";
import { gallery, inARow, person, raw, spaced, zoom } from "./threePeople.js";

const off = (a: Box, b: Box, k: number) => Math.max(...(["x", "y", "w", "h"] as const).map((d) => Math.abs(a[d] * k - b[d])));
for (const [name, make, from] of [
  ["two on top and one below, touching", () => zoom(), "rows"], ["a dark room at the bottom", () => zoom([0, 2, 1]), "rows"], ["a dark room at the top left", () => zoom([1, 0, 2]), "rows"],
  ["with gaps on gray", () => spaced(), "rows"], ["with gaps on white", () => spaced("#ffffff"), "rows"], ["in a row", () => inARow(), "row"], ["in a row with gaps", () => inARow(12), "row"],
] as const) test(`three people, ${name}: each one's own picture`, async () => {
  const g = await make();
  for (const width of [480, 640, 1280]) {
    const f = await raw(g.jpg, width), got = findThree(f.rgb, f.w, f.h), k = 1280 / width;
    assert.equal(got?.from, from, `${width} wide`);
    got!.people.forEach((p, i) => assert.ok(off(p, g.pics[i], k) <= Math.max(6, 3 * k), `${width} wide, person ${i + 1}: ${JSON.stringify(p)}`));
    assert.ok(sameThree(got, got, f.w)); assert.ok(!sameThree(got, null, f.w));
  }
});

test("not three people: nothing is found, and the clip is made as before", async () => {
  const W = 1280, H = 720, half = (who: 0 | 1 | 2, x: number, y: number) => ({ who, x, y, w: 640, h: 360 });
  const page = Buffer.from(`<svg width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><rect x="60" y="40" width="1160" height="300" fill="#dde6f2"/><rect x="60" y="370" width="370" height="280" fill="#c33"/><rect x="455" y="370" width="370" height="280" fill="#393"/><rect x="850" y="370" width="370" height="280" fill="#339"/><text x="90" y="120" font-size="60">Our plans</text></svg>`);
  const slides = Buffer.from(`<svg width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/><rect width="1280" height="500" fill="#eef"/><text x="90" y="220" font-size="90">Quarter three</text></svg>`);
  const below = { input: (await person(0, 390, 220)).png, left: 445, top: 500 };
  const no: Record<string, Buffer> = {
    "two people in our studio": readFileSync("script/fixtures/studio-two-tiles.jpg"),
    "one person": readFileSync("script/fixtures/one-person-vertical.jpg"),
    "four people": (await gallery([half(0, 0, 0), half(1, 640, 0), half(2, 0, 360), half(1, 640, 360)])).jpg,
    "five people": (await gallery([0, 1, 2, 3, 4].map((i) => ({ who: (i % 3) as 0 | 1 | 2, x: i < 3 ? i * 426 : 213 + (i - 3) * 426, y: i < 3 ? 120 : 360, w: 426, h: 240 })))).jpg,
    "two on top, nobody below": (await gallery([half(0, 0, 0), half(1, 640, 0)])).jpg,
    "two people, level": (await gallery([half(0, 0, 180), half(1, 640, 180)])).jpg,
    "one below in the middle only": (await gallery([half(0, 320, 360)])).jpg,
    "a shared screen over one person": await sharp(slides).composite([below]).jpeg().toBuffer(),
    "a web page with three cards": await sharp(page).jpeg().toBuffer(),
    "one wide picture over a person": await sharp(slides).composite([{ input: (await person(0, 1280, 360)).png, left: 0, top: 0 }, { input: (await person(2, 640, 360)).png, left: 320, top: 360 }]).jpeg().toBuffer(),
    "all black": await sharp({ create: { width: W, height: H, channels: 3, background: "#000" } }).jpeg().toBuffer(),
  };
  for (const [name, img] of Object.entries(no)) for (const width of [480, 960]) { const f = await raw(img, width); assert.equal(findThree(f.rgb, f.w, f.h), null, `${name}, ${width} wide`); }
  // And three were never two.
  for (const g of [await zoom(), await spaced(), await inARow()]) { const f = await raw(g.jpg, 480); assert.equal(findPair(f.rgb, f.w, f.h), null); }
});

test("where each one goes: inside the shape, under the title, nothing over anything else", () => {
  for (const H of [1920, 1080]) for (const band of [150, 220, 300]) {
    const p = panelsFor(3, 1080, H, band);
    assert.equal(p.length, 3);
    for (const b of p) assert.ok(b.x >= 0 && b.y >= band && b.x + b.w <= 1080 && b.y + b.h <= H && b.w % 2 === 0 && b.h % 2 === 0, JSON.stringify(b));
    p.forEach((a, i) => p.slice(i + 1).forEach((b) => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)));
    assert.equal(p[2].y + p[2].h, H, "down to the bottom");
  }
  assert.deepEqual(panelsFor(3, 1080, 1920, 220), [220, 788, 1356].map((y) => ({ x: 0, y, w: 1080, h: 564 })));
  assert.deepEqual(panelsFor(2, 1080, 1080, 220).map((p) => p.w), [538, 538]); assert.deepEqual(panelsFor(1, 1080, 1920, 220), [{ x: 0, y: 220, w: 1080, h: 1700 }]);
});

const inside = (c: Box, p: Box) => c.x >= p.x - 0.01 && c.y >= p.y - 0.01 && c.x + c.w <= p.x + p.w + 0.01 && c.y + c.h <= p.y + p.h + 0.01;
for (const [name, make] of [["two on top", () => zoom()], ["in a row", () => inARow()], ["with gaps", () => spaced()]] as const) for (const H of [1920, 1080]) test(`${name}, ${H === 1920 ? "vertical" : "square"}: three whole heads, about one size, and captions off every face`, async () => {
  const g = await make(), got = threeFor(g.pics, 1080, H, 220, g.heads);
  assert.ok(got);
  got!.forEach((h, i) => {
    assert.ok(inside(h.crop, g.pics[i]), `person ${i + 1}: only their own picture`); assert.ok(Math.abs(h.crop.w / h.crop.h - h.to.w / h.to.h) < 1e-6, "nothing stretched");
    assert.ok(inside(lands(g.heads[i], h), h.to), `person ${i + 1}: the head whole`);
  });
  const sizes = got!.map((h, i) => lands(g.heads[i], h).h);
  assert.ok(Math.max(...sizes) / Math.min(...sizes) < (H === 1920 ? 1.25 : 1.6), `heads: ${sizes.map(Math.round)}`);
  const faces = got!.map((h, i) => landsAt(g.heads[i], h)), tall = 212, c = captionSpot(H === 1920 ? faces.slice(-2) : faces, H, 220, tall, got![2].to.y - 2, true), ink = tall * c.scale * 0.425;
  for (const { usual: b } of faces) assert.ok(c.centre + ink <= b.y + b.h * 0.34 + 1 || c.centre - ink >= b.y + b.h * 0.86 - 1, `captions at ${Math.round(c.centre)} over a face ${Math.round(b.y)}-${Math.round(b.y + b.h)}`);
});

test("somebody who moves, a head too big, and nobody found", async () => {
  const g = await zoom(), h = g.heads.map((b) => ({ ...b }));
  // Leaning a long way: their usual place is always in, and the cut follows them out.
  const lean = { ...h[0], x: g.pics[0].x + 20 }, moves = { ...h[0], reach: { x: lean.x, y: h[0].y, w: h[0].x + h[0].w - lean.x, h: h[0].h }, seen: [{ t: 0.4, b: h[0] }, { t: 5, b: lean }, { t: 9, b: h[0] }] };
  const got = threeFor(g.pics, 1080, 1080, 220, [moves, h[1], h[2]]);
  assert.ok(got); assert.ok(inside(lands(h[0], got![0]), got![0].to));
  const { looks } = landsAt(moves, got![0]);
  for (const b of looks) assert.ok(b.x >= got![0].to.x - 1 && b.x + b.w <= got![0].to.x + got![0].to.w + 1, JSON.stringify(b));
  // Filling their whole picture: it can't be whole in a wide, low place, so all three are shown whole instead.
  assert.equal(threeFor(g.pics, 1080, 1080, 220, [h[0], h[1], { x: 420, y: 364, w: 420, h: 340 }]), null);
  // Heads we couldn't find: a cut of a third of somebody's picture is a guess.
  assert.equal(threeFor(g.pics, 1080, 1080, 220, [null, null, null]), null);
});

test("as the podcaster placed them: inside each one's own picture, the same place back again", async () => {
  const { pics } = await zoom(), src = { w: 1280, h: 720 };
  for (let n = 0; n < 200; n++) for (const H of [1920, 1080]) setThree([0, 1, 2].map(() => [{ x: Math.random(), y: Math.random(), h: 0.02 + Math.random() * 0.98 }]), pics, src, 1080, H, 220).forEach((h, i) => assert.ok(inside(h.crop, pics[i]) && Math.abs(h.crop.w / h.crop.h - h.to.w / h.to.h) < 1e-6));
});

test("three people whatever their hair, skin, clothes or room, touching or with a thin gap", async () => {
  const base: Drawn = { skin: SKIN.light, hair: HAIR.brown, clothes: CLOTHES.red, room: ROOM.plain, long: true }, black = { hair: HAIR.black };
  const looks: Partial<Drawn>[] = [black, { ...black, skin: SKIN.deep }, { clothes: CLOTHES.black }, { ...black, covered: true }, { room: ROOM.veryDark }, { ...black, skin: SKIN.deep, clothes: CLOTHES.black, room: ROOM.veryDark }];
  for (const gap of [0, 12]) for (const look of looks) for (const who of [[0], [1], [2], [0, 1, 2]]) {
    const w = (1280 - gap) / 2, h = Math.round(w * 9 / 16), b = [[0, 0], [w + gap, 0], [(1280 - w) / 2, h + gap]].map(([x, y]) => ({ x: Math.round(x), y: Math.round(y), w, h }));
    const f = await small(await studio(b.map((box, i) => ({ p: { ...base, ...(who.includes(i) ? look : {}) }, box })), "#000000", 1280, 2 * h + gap)), got = findThree(f.rgb, f.w, f.h), name = `${JSON.stringify(look)}, ${who}, gap ${gap}`;
    assert.ok(got, name); got.people.forEach((t, i) => { for (const d of ["x", "y", "w", "h"] as const) assert.ok(Math.abs(t[d] * 1280 / f.w - b[i][d]) <= 14, `${name}: ${i} ${d}`); });
  }
});
test("captions with three people: always between the last two, off every face", () => {
  const f = (y: number, h = 330) => ({ x: 400, y, w: 260, h }), at = (b: ReturnType<typeof f>, ...by: number[]) => ({ usual: b, looks: [b, ...by.map((d) => ({ ...b, y: b.y + d }))] });
  // Room above the second person as well as below them: still below. And the same when the last one leans up for a moment.
  for (const [two, three, lean] of [[850, 1500, 0], [900, 1440, -60], [830, 1460, -90]] as const) {
    const s = captionSpot([at(f(300)), at(f(two)), at(f(three), 0, 0, 0, 0, lean)], 1920, 220, 180, 1354, true);
    assert.ok(s.centre > two + 330 * 0.86 && s.centre < three + 330 * 0.34, JSON.stringify(s)); assert.equal(s.scale, 1);
  }
});
test("square with three: the words are clear of the head below and of the chins above", () => {
  const W = 1080, H = 1080, band = 220, tall = 195, pics = [{ x: 0, y: 0, w: 640, h: 360 }, { x: 640, y: 0, w: 640, h: 360 }, { x: 320, y: 360, w: 640, h: 360 }];
  const to = panelsFor(3, W, H, band); assert.ok(to[2].h > to[0].h * 1.4, "the wide one below is the taller");
  // Heads of the sizes a call has: the two on top, and one below with its top a third of the way down.
  for (const [a, b, c] of [[45, 25, 465], [50, 10, 466], [48, 60, 464]]) {
    const heads = [{ x: 370, y: a, w: 130, h: 195 }, { x: 885, y: b, w: 160, h: 230 }, { x: 490, y: c, w: 120, h: 178 }], g = threeFor(pics, W, H, band, heads)!;
    const f = heads.map((h, i) => landsAt(h, g[i])), s = captionSpot(f, H, band, tall, to[2].y - 2, true), ink = tall * s.scale * 0.425, low = f[2].usual;
    assert.equal(s.scale, 0.9, "one size in every square of three");
    assert.ok(low.y - (s.centre + ink) >= 24, `${Math.round(low.y - s.centre - ink)} px over the head below`);
    for (const { usual: u } of f.slice(0, 2)) assert.ok(s.centre - ink >= u.y + u.h, `on a chin: ${Math.round(s.centre - ink)} ${Math.round(u.y + u.h)}`);
  }
});
test("vertical with three: the words are off the head below and off the chin above", () => {
  const W = 1080, H = 1920, band = 220, tall = 212, pics = [{ x: 0, y: 0, w: 640, h: 360 }, { x: 640, y: 0, w: 640, h: 360 }, { x: 320, y: 360, w: 640, h: 360 }], to = panelsFor(3, W, H, band);
  // The one below with the top of their head from high in their picture to low in it, and the second person's chin high and low.
  for (const [b, c, size] of [[10, 466, 178], [48, 464, 178], [25, 452, 190], [30, 445, 200]]) {
    const heads = [{ x: 370, y: 45, w: 130, h: 195 }, { x: 885, y: b, w: 160, h: 230 }, { x: 490, y: c, w: 120, h: size }], g = threeFor(pics, W, H, band, heads)!;
    const f = heads.map((h, i) => landsAt(h, g[i])), s = captionSpot(f, H, band, tall, to[2].y - 2, true), ink = tall * s.scale * 0.425, low = f[2].usual, two = f[1].usual;
    assert.ok(low.y >= s.centre + ink, `${b} ${c}: ${Math.round(s.centre + ink - low.y)} px onto the head below`); assert.ok(s.centre - ink >= two.y + two.h, `${b} ${c}: on the chin above`);
    assert.ok(low.y + low.h <= H * 0.985, "air under the last chin"); g.forEach((h, i) => assert.ok(inside(h.crop, pics[i])));
  }
});
