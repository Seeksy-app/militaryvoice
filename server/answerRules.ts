// What Alex and every agent answering podcasters may and may not answer (Andrew, 21 Dec 2026). One wording for Ask Alex
// (help.ts), the per-account guides (guide.ts) and Alex's email drafts (inbox.ts), so they never drift apart.
// - Everything about the platform gets an answer. No deflecting.
// - Off limits, only two: (1) the asker's money details (billing, payment methods, payouts, refunds, invoices, pricing
//   exceptions): point to Plan & billing, then the approved line; public plan prices and credits stay answerable.
//   (2) Another account's private info: refused plainly, never handed off as if we might share it.
// - Account-specific answers only to that account: signed in as it (not an admin viewing as them), or a DKIM-verified
//   email from it (accountFacts.ts senderVerified).

/** The approved escalation line. Never "a person" or "a human". */
export const GET_BACK_LINE = "Someone will get back to you as soon as possible.";

/** Said for a question about someone else's account. Not handed off: there is nothing for the team to share. */
export const OTHERS_PRIVATE_LINE = "I can't share details about another show or account. Anything they've made public is on their own page.";

/** Money details, for any agent. `end` says how that agent marks the reply (a token, or a JSON field). */
export const moneyRule = (where: string, end: string) =>
  `- Money details are off limits: the asker's own billing, payment method, card, payout, refund, invoice, a failed or disputed charge, or a price exception (a discount, a deal, a coupon). Say that's on their Plan & billing page${where}, then "${GET_BACK_LINE}" ${end} Public plan prices, what each plan includes, and credits are platform facts: answer those from the knowledge like any other question.`;

export const PLATFORM_RULE = `- Answer every question about the platform: its tools, the dashboard, the studio, Social Bio Link, guests, episodes, Pōstify, newsletters, settings and how-tos. The knowledge covers these; look there first and give the answer. Don't deflect a platform question or hand it off when the knowledge answers it.`;

export const OTHERS_RULE = `- Another account's private details are off limits: nothing about a show, host, guest or subscriber that isn't the asker's own (their downloads, stats, earnings, plan, bookings, recordings, contact details), beyond what's already on a public page. Say exactly "${OTHERS_PRIVATE_LINE}" and stop. Don't hand it off and don't suggest the team might share it.`;

/** Whose account the asker can hear about. */
export const OWN_ACCOUNT_RULE = (signedInPart: string) =>
  `- Their own account: ${signedInPart}`;
