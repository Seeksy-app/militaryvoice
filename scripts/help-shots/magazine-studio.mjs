#!/usr/bin/env node
// The studio picture on Creator Edition page 11 (client/public/edition/ui-studio.jpg), 23 Dec 2026.
//
//   node scripts/help-shots/magazine-studio.mjs [out.jpg]
//
// The real studio with two of our sample people (components/platform/fakeCamera.ts), each on a made-up camera, in a
// throwaway room on this machine. Every /api call is answered here: nothing reaches a server and nothing records.
// After it, print the PDF again: the magazine's page 11 carries this picture.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { AccessToken } from "livekit-server-sdk";
import { routes as base, studio as demo } from "./fixtures.mjs";
import { ROOM, stageRoutes } from "./articles.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = process.argv[2] ?? join(root, "client/public/edition/ui-studio.jpg");
const tmp = join(tmpdir(), "mv-help-shots");
mkdirSync(tmp, { recursive: true });
await fetch("http://127.0.0.1:7880").catch(() => { throw new Error("Start the room first: livekit-server --dev --bind 127.0.0.1"); });

const SHOW = "The Long Watch", HOST = "Dana Ortiz", GUEST = "Marcus Hale";
const cam = (who) => {
  const f = join(tmp, `mag-${who}.y4m`);
  execFileSync("ffmpeg", ["-loglevel", "error", "-loop", "1", "-i", join(root, `client/public/platform/cam-${who}.jpg`), "-vf", "scale=1280:720:flags=lanczos", "-t", "1", "-r", "15", "-pix_fmt", "yuv420p", "-y", f]);
  return f;
};
const blue = { background: { kind: "color", value: "blue" } };
// The studio's own "Two people, tall" layout (BOX_PRESETS in shared/roomLook.ts).
const tall = ["host", "next"].map((who, i) => ({ id: `b${i}`, kind: "camera", who, x: i ? 0.51 : 0.04, y: 0.08, w: 0.45, h: 0.84, shape: "rounded" }));
const look = () => ({ look: {
  rev: 1, ...blue, logo: null, logos: [], backgrounds: [], banners: [], intro: null, outro: null,
  scenes: [
    { id: "s1", n: 1, name: "The interview", layout: "side", stage: [], type: "two", people: 2, look: blue, boxes: tall },
    { id: "s2", n: 2, name: "Side by side", layout: "side", stage: [], type: "two", people: 2, look: blue },
    { id: "s3", n: 3, name: "Sharing a screen", layout: "screen", stage: [], type: "media", people: 1, look: blue },
  ],
  videos: [], sounds: [], music: [], soundVolume: 0.8, musicVolume: 0.25, musicLoop: true,
} });
const studio = { ...demo, name: SHOW, you: HOST, studioName: SHOW, showTitle: SHOW };
const token = async (identity, name, role) => {
  const at = new AccessToken("devkey", "secret", { identity, name, attributes: { role, stage: "on", who: identity } });
  at.addGrant({ room: ROOM, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: role === "host" });
  return { url: "ws://127.0.0.1:7880", token: await at.toJwt(), name };
};
const routes = {
  ...base, ...stageRoutes(look),
  "GET /api/host/my-studio": studio,
  "POST /api/host/my-studio/token": () => token("owner-501-demo", HOST, "host"),
};

const vite = await createServer({ configFile: join(root, "vite.config.ts"), logLevel: "error", server: { port: 5198 } });
await vite.listen();
const open = async (who, answers) => {
  const b = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${cam(who)}`] });
  const ctx = await b.newContext({ viewport: { width: 1560, height: 872 }, deviceScaleFactor: 1.5, colorScheme: "light", locale: "en-US", timezoneId: "America/New_York", permissions: ["camera", "microphone"] });
  await ctx.addInitScript(() => { try { localStorage.setItem("theme", "light"); } catch { /* */ } });
  const page = await ctx.newPage();
  await page.route("**/api/**", async (r) => {
    const req = r.request(), path = new URL(req.url()).pathname;
    let v = await answers(path, req);
    if (v === undefined) v = routes[`${req.method()} ${path}`];
    if (typeof v === "function") v = await v(req);
    const [status, body] = Array.isArray(v) && typeof v[0] === "number" ? v : [200, v ?? null];
    await r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return { b, page };
};

const browsers = [];
try {
  const host = await open("dana", () => undefined);
  browsers.push(host.b);
  await host.page.goto("http://localhost:5198/my-studio");
  await host.page.getByRole("button", { name: /Enter studio/ }).click({ timeout: 60000 });
  await host.page.getByTestId("my-studio-live").waitFor({ timeout: 30000 });
  await host.page.waitForTimeout(3000);
  await host.page.getByRole("button", { name: "Got it" }).click({ timeout: 3000 }).catch(() => {});

  const guest = await open("marcus", (path) => (path.endsWith("/token") ? token("guest-demo1", GUEST, "guest") : path.startsWith("/api/my-studio/invite/") ? { name: SHOW } : undefined));
  browsers.push(guest.b);
  await guest.page.goto("http://localhost:5198/my-studio/join/demo-invite");
  await guest.page.locator("#studio-name").fill(GUEST);
  await guest.page.getByRole("button", { name: /^Join/ }).click();
  await host.page.getByText(GUEST).first().waitFor({ timeout: 30000 });
  await host.page.waitForTimeout(8000);
  await host.page.addStyleTag({ content: `[data-testid="button-help-open"],[data-testid="button-checklist-open"],[data-testid="panel-checklist"],[data-testid="guide"]{display:none!important}` });
  // The stage leads the picture: the side panel closed and the practice card put away.
  await host.page.getByRole("button", { name: "Hide the practice guest" }).click();
  await host.page.getByTestId("rail-hide").click();
  await host.page.mouse.move(2, 2);
  await host.page.getByText("Practice guest hidden").first().waitFor({ state: "detached", timeout: 20000 });
  await host.page.waitForTimeout(1500);
  const png = await host.page.screenshot();
  await sharp(png).resize(2200, 1229, { fit: "cover", position: "top" }).jpeg({ quality: 88, mozjpeg: true }).toFile(out);
  console.log("✓", out);
} finally {
  for (const b of browsers) await b.close();
  await vite.close();
}
process.exit(0);
