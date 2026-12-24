// The clip maker builds on the VPS from only the files agent/vps/update.sh sends it. A file outside them stops the build without a word
// on the site, and the old worker keeps running (24 Dec 2026). So: everything the Dockerfile copies and the worker imports is on the list.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, ".."), read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
const sent = read("agent/vps/update.sh").match(/^PATHS=\(([^)]*)\)/m)?.[1].split(/\s+/).filter(Boolean) ?? [];
const isSent = (f: string) => sent.some((p) => f === p || f.startsWith(`${p}/`));

test("everything the worker's Dockerfile copies is sent to the box", () => {
  const copied = [...read("agent/Dockerfile").matchAll(/^COPY (?!--from)(\S+) /gm)].map((m) => m[1]);
  assert.ok(sent.length >= 4 && copied.length >= 4);
  assert.deepEqual(copied.filter((f) => !isSent(f)), []);
});

test("everything the worker imports is sent to the box", () => {
  const files = fs.readdirSync(path.join(root, "agent"), { recursive: true }).map(String).filter((f) => f.endsWith(".ts")).map((f) => `agent/${f}`);
  const missing: string[] = [];
  for (const f of files) for (const m of read(f).matchAll(/^(?!import type\b|export type\b)(?:import|export)\b[^;]*?from\s+"(\.[^"]+)"|\bimport\("(\.[^"]+)"\)/gm)) {
    const to = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1] ?? m[2])).replace(/\.js$/, ".ts");
    if (!isSent(to)) missing.push(`${f} -> ${to}`);
  }
  assert.ok(files.length > 10);
  assert.deepEqual(missing, []);
});
