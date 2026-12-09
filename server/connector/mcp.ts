// The connector itself: MCP over Streamable HTTP at /mcp, stateless (one POST, one JSON answer, no sessions or
// server-sent streams), so it runs as an ordinary Vercel function. Hand-rolled on purpose: it is five JSON-RPC
// methods, and it keeps the SDK's transport and Zod versions out of our Vercel bundle.
import type { Express, Request, Response } from "express";
import { callerFor } from "./oauth.js";
import { ORIGIN, connectorOpen, connectorOpenTo, logCall, onScaleOrPro, overLimit } from "./store.js";
import { TOOLS, ToolError } from "./tools.js";
import { OWN_ORIGINS } from "../origins.js";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const INSTRUCTIONS =
  "These tools read the signed-in creator's own MilitaryVoices account: their shows, episodes and transcripts, download stats, clips and social posts, calendar, guests, and Discovery search. Everything is read-only: nothing here posts, publishes, sends or spends. Use my_shows and episodes first to get ids.";

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const reply = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Server-side callers send no Origin; a browser page that isn't one of these can't drive the connector. */
const ORIGINS = new Set([ORIGIN, ...Array.from(OWN_ORIGINS), "https://claude.ai", "https://claude.com", "https://chatgpt.com"]);
const originOk = (o: string | undefined) => !o || ORIGINS.has(o) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

function unauthorized(res: Response, why = "") {
  res.status(401).set("WWW-Authenticate", `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp", scope="mv.read"${why ? `, error="invalid_token", error_description="${why}"` : ""}`)
    .json({ error: "unauthorized", error_description: why || "Sign in to MilitaryVoices to use this connector." });
}

async function handle(m: Rpc, caller: { email: string; grantId: number }, origin: string): Promise<unknown | null> {
  const id = m.id;
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return fail(id, -32600, "Invalid request.");
  if (id === undefined) return null; // a notification (notifications/initialized and friends): nothing to say back.
  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      return reply(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "militaryvoices", title: "MilitaryVoices", version: "1.0.0", websiteUrl: ORIGIN },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, {
        tools: TOOLS.map((t) => ({
          name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
          _meta: { securitySchemes: [{ type: "oauth2", scopes: ["mv.read"] }] },
        })),
      });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${name}`);
      const args = (m.params?.arguments && typeof m.params.arguments === "object" ? m.params.arguments : {}) as Record<string, unknown>;
      const t0 = Date.now();
      const say = (text: string, isError = false) => reply(id, { content: [{ type: "text", text }], isError });
      // Checked on every call, not just at sign-in: a plan that lapsed or a switch turned off stops here.
      if (!(await onScaleOrPro(caller.email)).ok) return say("This needs a MilitaryVoices Scale or Pro plan. See plans at https://www.militaryvoices.io/pricing.", true);
      const limited = await overLimit(caller.email, name);
      if (limited) return say(limited, true);
      try {
        const out = await tool.run(caller.email, args, { origin });
        await logCall(caller.grantId, caller.email, name, true, Date.now() - t0).catch(() => {});
        return reply(id, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out, isError: false });
      } catch (e) {
        await logCall(caller.grantId, caller.email, name, false, Date.now() - t0).catch(() => {});
        if (e instanceof ToolError) return say(e.message, true);
        console.error(`connector ${name} failed:`, (e as Error).message);
        return say("Something went wrong reading that from MilitaryVoices. Try again in a minute.", true);
      }
    }
    default:
      return fail(id, -32601, `Method not found: ${m.method}`);
  }
}

export function registerConnectorMcp(app: Express): void {
  app.post("/mcp", async (req: Request, res: Response) => {
    if (!(await connectorOpen())) return res.status(404).json({ error: "not_found" });
    if (!originOk(req.get("origin"))) return res.status(403).json({ error: "forbidden_origin" });
    const caller = await callerFor(req);
    if (!caller) return unauthorized(res, req.get("authorization") ? "The token has expired or was revoked." : "");
    if (!(await connectorOpenTo(caller.email))) return res.status(403).json({ error: "not_open", error_description: "Connecting Claude and ChatGPT isn't open on this account yet." });
    // The loopback for Discovery goes to this same deployment (so a preview build talks to itself).
    const host = req.get("host") ?? "";
    const origin = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? `http://${host}` : ORIGIN;
    const body = req.body as Rpc | Rpc[] | undefined;
    if (!body || typeof body !== "object") return res.status(400).json(fail(null, -32700, "Parse error."));
    const batch = Array.isArray(body) ? body.slice(0, 20) : [body];
    const out = (await Promise.all(batch.map((m) => handle(m, caller, origin)))).filter((x) => x !== null);
    if (!out.length) return res.status(202).end();
    res.set("Cache-Control", "no-store").json(Array.isArray(body) ? out : out[0]);
  });
  // No server-to-client stream and no sessions to end.
  // While the switch is off these are 404 too, like everything else here.
  const notPost = async (_req: Request, res: Response) => {
    if (!(await connectorOpen())) return res.status(404).json({ error: "not_found" });
    res.status(405).set("Allow", "POST").json({ error: "method_not_allowed" });
  };
  app.get("/mcp", notPost);
  app.delete("/mcp", notPost);
}
