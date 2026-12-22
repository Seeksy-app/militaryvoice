// Sending a broadcast someone has claimed (storage.claimBroadcast, PM 22 Dec 2026): everyone in its segment it hasn't
// reached yet, each send recorded as it goes, then marked sent. A run that stops partway leaves it "sending"; whoever
// carries it on after the lease skips everyone already in broadcast_sends, so nobody gets it twice.
// No database here: routes.ts hands in the steps, so the rules are tested on their own (script/broadcast-claim.test.ts).

export type DeliverSteps<R, E> = {
  /** Who it has already reached, lower-cased. */
  sentTo: () => Promise<Set<string>>;
  /** One email: its send id, or null when it didn't go. */
  send: (email: E) => Promise<string | null>;
  record: (to: string, sendId: string) => Promise<void>;
  /** Marks it sent; returns everyone it reached, across every run. */
  markSent: () => Promise<number>;
  emailFor: (r: R) => Promise<E>;
  onError?: (err: unknown) => void;
};

export async function deliverClaimed<R extends { email: string }, E>(recipients: R[], s: DeliverSteps<R, E>) {
  const done = await s.sentTo();
  let sent = 0, failed = 0, skipped = 0;
  for (const r of recipients) {
    const key = r.email.trim().toLowerCase();
    if (done.has(key)) { skipped++; continue; }
    done.add(key); // the same address twice in one list gets one email
    try {
      const id = await s.send(await s.emailFor(r));
      if (id) {
        sent++;
        await s.record(r.email, id);
      } else failed++;
    } catch (err) {
      failed++;
      s.onError?.(err);
    }
  }
  const reached = await s.markSent();
  return { sent, failed, skipped, total: recipients.length, reached };
}
