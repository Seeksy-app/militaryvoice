// The editor's timeline in a real browser: press Trim start & end, drag the Start handle once, and Start has moved.
// The playhead opens at 0:00, right on that handle, and used to take the first drag (23 Dec 2026).
// Run: npx tsx --test script/trim-first-drag.test.ts   (no server, no database)
// Needs Chrome on this computer, and playwright-core installed: it's in package.json, so run npm install first if it can't be found.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser, type Page } from "playwright-core";

const PAGE = "/@trim-test", ENTRY = "/src/@trim-test.tsx";
const app = `
import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TrimStrip } from "@/components/TrimStrip";
import "@/index.css";
function App() {
  const video = useRef(null);
  const [trim, set] = useState([0, 1860]);
  const [on, setOn] = useState(false);
  return <TooltipProvider><video ref={video} hidden />
    <TrimStrip videoRef={video} duration={1860} time={0} start={trim[0]} end={trim[1]} onChange={(a, b) => set([a, b])} minLen={5} tone="gold" flags trimming={on}
      actions={<button onClick={() => setOn(true)}>Trim start & end</button>} lead={<div style={{ width: 96, height: 56 }} />} tail={<div style={{ width: 96, height: 56 }} />} />
    <output>{trim.map(Math.round).join(" ")}</output></TooltipProvider>;
}
createRoot(document.getElementById("root")).render(<App />);`;

let vite: ViteDevServer, browser: Browser, base = "";
before(async () => {
  vite = await createServer({
    configFile: "vite.config.ts", logLevel: "error", server: { port: 0, host: "127.0.0.1", hmr: false },
    plugins: [{
      name: "trim-test", enforce: "pre",
      resolveId: (id) => (id.endsWith("@trim-test.tsx") ? ENTRY : null),
      load: (id) => (id === ENTRY ? app : null),
      configureServer: (s) => { s.middlewares.use(PAGE, async (_q, r) => { r.setHeader("Content-Type", "text/html"); r.end(await s.transformIndexHtml(PAGE, `<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div><script type="module" src="${ENTRY}"></script>`)); }); },
    }],
  });
  await vite.listen();
  base = vite.resolvedUrls!.local[0].replace(/\/$/, "");
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => { await browser?.close(); await vite?.close(); });

const kept = async (p: Page) => (await p.locator("output").innerText()).split(" ").map(Number);
/** One drag of a handle by its middle, as a hand does it. */
async function drag(p: Page, handle: string, dx: number, touch: boolean) {
  const b = (await p.getByTestId(handle).boundingBox())!;
  const x = b.x + b.width / 2, y = b.y + b.height / 2, steps = 8;
  if (!touch) {
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y, { steps }); await p.mouse.up();
  } else {
    const c = await p.context().newCDPSession(p);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: number) => c.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [{ x: at, y }] });
    await send("touchStart", x); for (let i = 1; i <= steps; i++) await send("touchMove", x + (dx * i) / steps); await send("touchEnd");
  }
  await p.waitForTimeout(150);
}

for (const [name, width, height, touch] of [["mouse at 1180", 1180, 800, false], ["mouse at 390", 390, 844, false], ["touch at 390", 390, 844, true]] as const) {
  test(`${name}: the first drag of each handle moves it`, async () => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    await p.goto(base + PAGE);
    const button = p.getByText("Trim start & end");
    if (touch) await button.tap(); else await button.click();
    assert.deepEqual(await kept(p), [0, 1860]);
    await drag(p, "trim-handle-start", 50, touch);
    const [start, end] = await kept(p);
    assert.ok(start > 60, `Start is still at ${start}`);
    assert.equal(end, 1860);
    await drag(p, "trim-handle-end", -50, touch);
    const [s2, e2] = await kept(p);
    assert.equal(s2, start);
    assert.ok(e2 < 1800, `End is still at ${e2}`);
    if (width < 640) {
      const strip = (await p.getByTestId("trim-strip").boundingBox())!, ruler = (await p.getByTestId("trim-ruler").boundingBox())!;
      assert.ok(ruler.width > strip.width - 24, `The timeline is ${ruler.width} of ${strip.width}`);
    }
    await ctx.close();
  });
}
