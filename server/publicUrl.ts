// Links we fetch on someone's say-so (29 Nov 2026): https only, and only to the public internet.
//
// A link handed to us could point at our own machines (localhost, the cloud metadata address 169.254.169.254, a private
// network) and have us fetch what's there. publicHttpsAddress refuses those: it resolves the host and refuses if any
// address it gets is loopback, link-local, private, CGNAT, unspecified, multicast or reserved, including IPv4 hidden
// inside IPv6 (::ffff:a.b.c.d, NAT64, 6to4). The clip worker keeps its own copy in agent/clipper.ts (its image can't
// import server/), which also pins the fetch to the address it checked and never follows a redirect.
import dns from "node:dns/promises";
import net from "node:net";

/** The eight 16-bit groups of an IPv6 address, or null. */
function v6groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const dotted = s.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number);
    s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const part = (h: string) => (h ? h.split(":").map((x) => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN)) : []);
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const g = [...head, ...Array(fill).fill(0), ...tail];
  return g.length === 8 && g.every((x) => Number.isInteger(x)) ? g : null;
}

/** True for any address we must never fetch from. Anything that isn't an IP address counts as private. */
export function ipIsPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (!net.isIPv6(ip)) return true;
  const g = v6groups(ip);
  if (!g) return true;
  const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (g.slice(0, 5).every((x) => x === 0)) {
    if (g[5] === 0xffff) return ipIsPrivate(v4(g[6], g[7])); // ::ffff:a.b.c.d
    if (g[5] === 0) return g[6] === 0 ? true : ipIsPrivate(v4(g[6], g[7])); // ::, ::1, ::a.b.c.d
    return true;
  }
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return ipIsPrivate(v4(g[6], g[7])); // NAT64
  if (g[0] === 0x2002) return ipIsPrivate(v4(g[1], g[2])); // 6to4
  return (
    (g[0] & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g[0] & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g[0] & 0xffc0) === 0xfec0 || // fec0::/10 old site-local
    (g[0] & 0xff00) === 0xff00 || // multicast
    (g[0] === 0x2001 && g[1] === 0x0db8) // documentation
  );
}

/**
 * Check a link before anyone fetches it: https on the normal port, no user:password, and every address its host
 * resolves to on the public internet. Returns the parsed link and the address to fetch from. Throws a plain Error.
 */
export async function publicHttpsAddress(raw: string): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    throw new Error("That isn't a link.");
  }
  if (url.protocol !== "https:") throw new Error("Only https links can be fetched.");
  if (url.username || url.password) throw new Error("Links with a name and password in them can't be fetched.");
  if (url.port && url.port !== "443") throw new Error("Only links on the normal https port can be fetched.");
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  let addresses: string[];
  if (net.isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address);
    } catch {
      throw new Error("That link's site can't be found.");
    }
  }
  if (!addresses.length || addresses.some(ipIsPrivate)) throw new Error("That link points at a private address, so it can't be fetched.");
  // IPv4 first when there is one: the fetch is pinned to this address, and not every box has an IPv6 route.
  return { url, address: addresses.find((a) => net.isIPv4(a)) ?? addresses[0] };
}
