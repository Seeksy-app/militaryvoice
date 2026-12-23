// The fan email preview, drawn by the server's own renderCreatorEmail (no database: email.ts only imports pure helpers),
// so the help pictures show the real email. Reads the preview request as JSON on stdin, writes the HTML.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderCreatorEmail } from "../../server/email.ts";

let raw = "";
for await (const c of process.stdin) raw += c;
const b = JSON.parse(raw || "{}");
const r = renderCreatorEmail({
  showName: "The Demo Show", banner: "", // like the server: the SmartLink's cover, or ours when there is none; the page's own banner key is not used
  pageUrl: "https://www.militaryvoices.io/thedemoshow", firstName: "Sam",
  subject: String(b.subject ?? ""), preheader: String(b.preheader ?? ""), bodyText: String(b.bodyText ?? " "), unsubscribeUrl: "#",
});
// Its pictures (all from client/public) go in as data, so the preview needs nothing from production or the dev server.
const type = (f: string) => (f.endsWith(".png") ? "image/png" : "image/jpeg");
process.stdout.write(r.html.replace(/src="https:\/\/www\.militaryvoices\.io\/([^"?]+)"/g, (_, f) => `src="data:${type(f)};base64,${readFileSync(join(import.meta.dirname, "../../client/public", f)).toString("base64")}"`));
