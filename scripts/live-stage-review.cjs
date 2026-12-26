// Run with Playwright on NODE_PATH. The bundle and stylesheet are local test builds.
// Every request is intercepted. No account, API server, devices or outbound traffic.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const [js, css] = process.argv.slice(2);
assert(js && css, "Pass the JS bundle and CSS paths");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [role, width] of [
      ["admin", 1180],
      ["crew", 820],
      ["client", 820],
      ["admin", 390],
      ["linked", 1024],
      ["capture", 1024],
      ["closed", 820],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: "block" });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(5000);
      const prod = {
        id: 1,
        name: "Pilot",
        myRole: "mv_admin",
        can: { edit: true },
        status: "rehearsal",
        timezone: "America/New_York",
      };
      const session = {
        id: 5,
        status: "confirmed",
        startsAt: new Date(Date.now() + 600000).toISOString(),
        endsAt: new Date(Date.now() + 1200000).toISOString(),
        durationMinutes: 10,
        title: "Opening",
      };
      let connected = true;
      let status = "idle";
      const actions = [];
      await page.route("**/*", (r) => {
        const url = new URL(r.request().url()),
          path = url.pathname;
        if (url.hostname !== "localhost") return r.abort();
        if (path.startsWith("/live"))
          return r.fulfill({
            contentType: "text/html",
            body: '<!doctype html><html><meta charset="utf-8"><link rel="stylesheet" href="/css"><body><div id="root"></div><script src="/bundle"></script></body></html>',
          });
        if (path === "/css" || path === "/bundle") return r.fulfill({ path: path === "/css" ? css : js });
        if (["linked", "capture"].includes(role) && path.startsWith("/api/production/")) {
          if (path.endsWith("/capture")) {
            if (r.request().method() === "POST") {
              const cmd = r.request().postDataJSON();
              actions.push(cmd.action);
              status =
                cmd.action === "start"
                  ? "starting"
                  : cmd.action === "end"
                    ? "finalizing"
                    : status === "starting"
                      ? "recording"
                      : "ready";
            }
            return r.fulfill({ json: { state: status, sessionId: 5, title: "Opening", attempt: "fixture" } });
          }
          const json = path.endsWith("/me")
            ? { open: true, admin: true, email: "test@example.invalid" }
            : path.endsWith("/productions")
              ? [prod]
              : path.endsWith("/stages")
                ? [{ id: 9, productionId: 1, name: "Main", studioId: 81, consoleEventId: connected ? 23 : null }]
                : path.endsWith("/run-of-show")
                  ? {
                      version: 4,
                      approvedVersion: role === "capture" ? 4 : 3,
                      state: role === "capture" ? "approved" : "changes_pending",
                      timezone: prod.timezone,
                      sessions: [session, { ...session, id: 6, status: "cancelled", title: "Cancelled item" }],
                    }
                  : [];
          return r.fulfill({ json });
        }
        return r.fulfill({ status: 403, json: {} });
      });
      const mock = ["linked", "closed", "capture"].includes(role) ? "" : "?mock=" + role;
      await page.goto("http://localhost/live" + mock);
      const text = (s) => page.getByText(s, { exact: true }).first();
      const steps = page.getByRole("navigation", { name: "Production steps" });
      if (role === "client" || role === "closed") {
        await page
          .getByText(role === "client" ? /Produced by MilitaryVoices/ : /isn't open for this account/)
          .first()
          .waitFor();
        assert.equal(await page.getByTestId("live-shell").count(), 0);
      } else {
        await text("Stage readiness").waitFor();
        if (role === "capture") {
          await steps.getByText("Run", { exact: true }).click();
          await page.getByLabel("Session to record").selectOption("5");
          page.once("dialog", (d) => d.dismiss());
          await text("Confirm session start").click();
          assert.deepEqual(actions, []);
          page.on("dialog", (d) => d.accept());
          await text("Confirm session start").click();
          await text("Check recording").click();
          await text("Confirm session end").click();
          await text("finalizing").waitFor();
          await text("Check recording").click();
          await text("ready").waitFor();
          assert.deepEqual(actions, ["start", "check", "end", "check"]);
        } else if (role === "linked") {
          await text("Opening").waitFor();
          await text("v4 · changes pending").waitFor();
          assert.equal(await text("Cancelled item").count(), 0);
          assert.equal(await text("Open stage studio").getAttribute("href"), "/live/control/studio/9?p=1");
          connected = false;
          await text("Open stage studio").click();
          await page
            .getByText(/Studio link unavailable/)
            .first()
            .waitFor();
          connected = true;
          const request = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/admin/studio");
          await page.reload();
          assert.equal(new URL((await request).url()).searchParams.get("studioId"), "81");
        } else {
          await steps.getByText("Run", { exact: true }).click();
          await text(role === "crew" ? "Field checks" : "Producer checks").waitFor();
          if (role === "admin") await page.getByRole("button", { name: "Field crew" }).click();
          await page.getByRole("checkbox").first().check();
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
          assert.equal(await text("Open stage studio").count(), 0);
          if (role === "crew") assert.equal(await text("Alex cues").count(), 0);
          await page.getByLabel("Stage", { exact: true }).selectOption({ index: 1 });
          assert.equal(await page.getByRole("checkbox").first().isChecked(), false);
          await steps.getByText("Plan", { exact: true }).click();
          await page.getByTestId("live-ros").waitFor();
        }
      }
      assert.deepEqual(errors, []);
      console.log(role, width, "passed");
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
