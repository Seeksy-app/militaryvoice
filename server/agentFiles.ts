// Files for agents and crawlers (PM for Andrew, 18 Dec, the Contentsquare "Agent Readiness" report).
// /llms.txt says what MilitaryVoices.io is and which pages are worth reading (shared/siteMeta.ts writes it).
// A file we don't have (/anything.txt, .json, .xml…) answers 404: before this, the app's shell came back with a 200,
// so a crawler saw a page for every guess. Page paths (no file extension) still open the app as before.
import type { Express } from "express";
import { llmsTxt } from "../shared/siteMeta.js";

/** Extensions that are always files, never app pages. vercel.json sends these paths to the API. */
export const FILE_EXT = /\.(txt|xml|json|md|ya?ml|env|ini|cfg|conf|config|toml|lock|log|bak|old|sql|php|aspx?|jsp|cgi|zip|gz|tar|rar|7z)$/i;

export function registerAgentFiles(app: Express): void {
  app.get("/llms.txt", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600");
    res.type("text/plain; charset=utf-8").send(llmsTxt());
  });
}

/** After every other route: a file path nothing answered is a real 404. */
export function registerFileNotFound(app: Express): void {
  app.get(FILE_EXT, (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
    res.status(404).type("text/plain; charset=utf-8").send("Not found.\n");
  });
}
