// Inbound sender check, Google Workspace default signing (PM, 22 Dec 2026). Verified only when Resend's own MTA header
// (authserv-id receive.forge.rmta.net) says dkim=pass AND header.d is exactly "<from domain, dots as dashes>.<digits>.gappssmtp.com".
// Run: npx tsx --test script/inbound-auth.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gappsAligned, headerPairs, RESEND_AUTHSERV_ID } from "../server/inboundAuth.js";

const FROM = "someone@example-host.tv";
const ar = (id: string, dkim: string) => ({ name: "Authentication-Results", value: `${id};\r\n dkim=${dkim};\r\n spf=pass smtp.mailfrom=example-host.tv;\r\n dmarc=none header.from=example-host.tv` });

test("a real Workspace pass from Resend's MTA is verified (list and object header shapes)", () => {
  const h = [ar(RESEND_AUTHSERV_ID, "pass header.d=example-host-tv.20260707.gappssmtp.com header.s=20230601 header.b=abc")];
  assert.equal(gappsAligned(h, FROM), true);
  assert.equal(gappsAligned({ "Authentication-Results": h[0].value }, FROM), true);
  assert.equal(gappsAligned({ "authentication-results": [h[0].value] }, FROM), true);
  assert.equal(gappsAligned(h, "SomeOne@Example-Host.TV"), true);
});

test("another workspace's gappssmtp key on a forged From fails", () => {
  const h = [ar(RESEND_AUTHSERV_ID, "pass header.d=attacker-com.20260101.gappssmtp.com header.s=x")];
  assert.equal(gappsAligned(h, FROM), false);
});

test("the d= must be exact: no extra label, no non-digit id, no other suffix, no prefix trick", () => {
  for (const d of [
    "example-host-tv.gappssmtp.com", "example-host-tv.abc.gappssmtp.com", "example-host-tv.2026.gappssmtp.com.evil.io",
    "evil.example-host-tv.2026.gappssmtp.com", "example-host-tv.2026.gappssmtp.co", "example-host.tv", "example-host-tv.2026.gappssmtp.com.",
    "example-host-tv-x.2026.gappssmtp.com", "example.host-tv.2026.gappssmtp.com",
  ]) assert.equal(gappsAligned([ar(RESEND_AUTHSERV_ID, `pass header.d=${d}`)], FROM), false, d);
});

test("a header from any other authserv-id is ignored, even with a perfect pass", () => {
  const pass = "pass header.d=example-host-tv.20260707.gappssmtp.com";
  for (const id of ["mx.google.com", "attacker.example", "receive.forge.rmta.net.evil.io", "xreceive.forge.rmta.net", "mail.receive.forge.rmta.net"]) {
    assert.equal(gappsAligned([ar(id, pass)], FROM), false, id);
  }
});

test("only Resend's header counts: a forged pass below it, or a planted one when Resend's is missing, cannot flip it", () => {
  const pass = "pass header.d=example-host-tv.20260707.gappssmtp.com";
  // Resend's own says fail, a sender-supplied copy further down says pass: the first Resend one wins.
  assert.equal(gappsAligned([ar(RESEND_AUTHSERV_ID, "fail header.d=example-host-tv.20260707.gappssmtp.com"), ar(RESEND_AUTHSERV_ID, pass)], FROM), false);
  // Only the topmost Authentication-Results counts. If Resend's own is missing and a sender planted a Resend-looking one
  // below mx.google.com's, it is not accepted.
  assert.equal(gappsAligned([ar("mx.google.com", "pass"), ar(RESEND_AUTHSERV_ID, pass)], FROM), false);
  assert.equal(gappsAligned([ar("mx.google.com", "fail"), ar(RESEND_AUTHSERV_ID, pass)], FROM), false);
  assert.equal(gappsAligned({ "authentication-results": ["mx.google.com; dkim=pass header.d=x.com", `${RESEND_AUTHSERV_ID}; dkim=pass header.d=example-host-tv.20260707.gappssmtp.com`] }, FROM), false);
  // A non-AR header between them changes nothing; Resend's on top still passes.
  assert.equal(gappsAligned([{ name: "Received-SPF", value: "none" }, ar(RESEND_AUTHSERV_ID, pass), ar("mx.google.com", "pass")], FROM), true);
});

test("not a pass, or no header, or no usable From: false", () => {
  assert.equal(gappsAligned([ar(RESEND_AUTHSERV_ID, "fail header.d=example-host-tv.20260707.gappssmtp.com")], FROM), false);
  assert.equal(gappsAligned([ar(RESEND_AUTHSERV_ID, "neutral header.d=example-host-tv.20260707.gappssmtp.com")], FROM), false);
  assert.equal(gappsAligned([ar(RESEND_AUTHSERV_ID, "pass")], FROM), false);
  assert.equal(gappsAligned([], FROM), false);
  assert.equal(gappsAligned(null, FROM), false);
  assert.equal(gappsAligned(undefined, FROM), false);
  const ok = [ar(RESEND_AUTHSERV_ID, "pass header.d=example-host-tv.20260707.gappssmtp.com")];
  for (const f of ["", "nobody", "x@", "x@localhost", "x@exa mple.com", "x@example-host.tv.evil.io"]) assert.equal(gappsAligned(ok, f), false, f);
});

test("a dkim=pass for a different signature does not borrow another method's d=", () => {
  const h = [{ name: "Authentication-Results", value: `${RESEND_AUTHSERV_ID}; dkim=fail header.d=other.com; spf=pass header.d=example-host-tv.20260707.gappssmtp.com` }];
  assert.equal(gappsAligned(h, FROM), false);
  const two = [{ name: "Authentication-Results", value: `${RESEND_AUTHSERV_ID}; dkim=fail header.d=other.com; dkim=pass header.d=example-host-tv.20260707.gappssmtp.com` }];
  assert.equal(gappsAligned(two, FROM), true);
});

test("headerPairs reads the list, object and list-valued object shapes", () => {
  assert.deepEqual(headerPairs([{ name: "A", value: "1" }]), [["A", "1"]]);
  assert.deepEqual(headerPairs({ A: "1", B: ["2", "3"] }), [["A", "1"], ["B", "2"], ["B", "3"]]);
  assert.deepEqual(headerPairs(null), []);
});

test("the exact shape Resend sent for a real Workspace sender (inbound 278): object of lists, Resend's line first", () => {
  const headers = {
    "authentication-results": [
      "receive.forge.rmta.net; spf=none smtp.mailfrom=<addr>; dkim=pass header.d=drphil-tv.20260707.gappssmtp.com header.i=@drphil-tv.20260707.gappssmtp.com; dmarc=none header.from=drphil.tv",
      "mx.google.com; dkim=pass header.i=@drphil-tv.20260707.gappssmtp.com header.s=20260707 header.b=g+luo6MN; spf=none smtp.mailfrom=<addr>",
    ],
  };
  assert.equal(gappsAligned(headers, "someone@drphil.tv"), true);
  assert.equal(gappsAligned(headers, "someone@drphil.com"), false); // different From domain
  assert.equal(gappsAligned(headers, "someone@phil.tv"), false);
});
