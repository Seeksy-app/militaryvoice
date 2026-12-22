// A connected channel's access token, for admin tools (22 Dec 2026). The tokens are SEALED at rest, so a row is only ever read
// through storage.getYoutubeAccount (it opens them) and a renewed token is only ever saved through storage.upsertYoutubeAccount
// (it seals them): never a raw select or update. The storage calls are passed in so this stays testable without a database.
export interface OpenAccount { refreshToken: string; accessToken: string; expiresAt: string; channelTitle: string }
export interface TokenDeps {
  /** The row's email, by id (an id only: the email goes nowhere else). */
  emailOf: (id: number) => Promise<string | null>;
  /** storage.getYoutubeAccount: the row with its tokens opened. */
  getAccount: (email: string) => Promise<OpenAccount | null | undefined>;
  /** storage.upsertYoutubeAccount: seals what it saves. */
  saveAccount: (email: string, patch: { refreshToken: string; accessToken: string; expiresAt: string }) => Promise<unknown>;
  refresh: (refreshToken: string) => Promise<{ access_token: string; expires_in: number }>;
  now?: () => number;
}

export async function accessTokenFor(id: number, deps: TokenDeps, force = false): Promise<{ token: string; channelTitle: string } | null> {
  const email = await deps.emailOf(id);
  if (!email) return null;
  const acct = await deps.getAccount(email);
  if (!acct) return null;
  const now = (deps.now ?? Date.now)();
  if (!force && acct.accessToken && acct.expiresAt && new Date(acct.expiresAt).getTime() > now + 60_000) return { token: acct.accessToken, channelTitle: acct.channelTitle };
  const t = await deps.refresh(acct.refreshToken);
  await deps.saveAccount(email, { refreshToken: acct.refreshToken, accessToken: t.access_token, expiresAt: new Date(now + t.expires_in * 1000).toISOString() });
  return { token: t.access_token, channelTitle: acct.channelTitle };
}
