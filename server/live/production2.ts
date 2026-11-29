// One-off (29 Nov 2026): production 2 becomes Andrew's real event. It was test production B ("Test production B
// (vendor)"), renamed "128th VFW National Convention" (Jul 31 – Aug 4 2027, stage "Exhibiter's Stage"), and still sat
// on the test vendor org with the test Crew Lead and a "Safe to delete" scope. Andrew said yes to moving it to its own
// client account and giving Exhibiter's Stage a studio (PM's question, 29 Nov).
//
// What it does, once, idempotently, and only to production 2:
//  1. a client org "Veterans of Foreign Wars" (made once; found again by the id it records in the audit log);
//  2. production 2 onto it, with a plain scope instead of the test text;
//  3. the test Crew Lead off it (status removed, as the Members screen does);
//  4. a hidden event (visible false: in no listing, sitemap or directory, not reachable by link) and a studio on it for
//     Exhibiter's Stage, so the console has something to run. The stage gets the studio.
// No email, no invite, nothing published. dry: true reports what it would do and writes nothing.
import { and, desc, eq } from "drizzle-orm";
import { db, storage } from "../storage.js";
import { auditLog, events, organizations, productionMembers, productions, stages, studios } from "../../shared/schema.js";
import { LIVE_TEST_CREW } from "../../shared/live.js";
import { audit, now } from "./access.js";

const ID = 2;
const NAME = "128th VFW National Convention";
const STAGE = "Exhibiter's Stage";
const ORG = "Veterans of Foreign Wars";
const SCOPE = "Live production of the 128th VFW National Convention, Jul 31 – Aug 4, 2027: Exhibiter's Stage.";
const EVENT_SLUG = "live-production-2";

export async function moveProduction2(by: string, dry: boolean) {
  const [p] = await db.select().from(productions).where(eq(productions.id, ID)).limit(1);
  if (!p || p.name !== NAME) throw new Error(`Production ${ID} isn't "${NAME}" (it's "${p?.name ?? "missing"}"): nothing done.`);
  const [st] = await db.select().from(stages).where(and(eq(stages.productionId, ID), eq(stages.name, STAGE))).limit(1);
  if (!st) throw new Error(`Production ${ID} has no stage "${STAGE}": nothing done.`);
  const [crew] = await db.select().from(productionMembers).where(and(eq(productionMembers.productionId, ID), eq(productionMembers.email, LIVE_TEST_CREW))).limit(1);
  // The org this made before, if it ran already (found by its audit row, never by name alone).
  const [made] = await db.select().from(auditLog).where(and(eq(auditLog.productionId, ID), eq(auditLog.what, "production2.org_created"))).orderBy(desc(auditLog.id)).limit(1);
  const madeOrgId = made ? Number(JSON.parse(made.after || "{}").orgId) || 0 : 0;
  const [ev] = await db.select().from(events).where(eq(events.slug, EVENT_SLUG)).limit(1);
  const before = { orgId: p.orgId, scope: p.scope, eventId: p.eventId, stage: { id: st.id, studioId: st.studioId }, testCrew: crew ? { id: crew.id, status: crew.status } : null, hiddenEvent: ev?.id ?? null, orgMadeBefore: madeOrgId || null };
  if (dry) return { dry: true, productionId: ID, before };

  const t = now();
  let orgId = madeOrgId;
  if (!orgId) {
    const [o] = await db.insert(organizations).values({ name: ORG, kind: "client", status: "approved", createdBy: by, createdAt: t, approvedAt: t }).returning();
    orgId = o.id;
    await audit(ID, by, "production2.org_created", "organization", o.id, null, { orgId: o.id, name: ORG });
  }
  let eventId = ev?.id ?? 0;
  if (!eventId) {
    const [e] = await db.insert(events).values({ slug: EVENT_SLUG, name: `${NAME} (LIVE)`, visible: false, isFeatured: false, closed: true,
      startAtUtc: "2027-07-31T13:00:00.000Z", durationHours: 24, timezone: "America/New_York", createdAt: t } as typeof events.$inferInsert).returning();
    eventId = e.id;
    await audit(ID, by, "production2.event_created", "event", e.id, null, { eventId: e.id, slug: EVENT_SLUG, visible: false });
  }
  let studioId = st.studioId;
  if (!studioId) {
    const s = await storage.createStudio(eventId, STAGE);
    studioId = s.id;
    const [after] = await db.update(stages).set({ studioId }).where(eq(stages.id, st.id)).returning();
    await audit(ID, by, "stage.updated", "stage", st.id, st, after);
  }
  if (p.orgId !== orgId || p.scope !== SCOPE || p.eventId !== eventId) {
    const [after] = await db.update(productions).set({ orgId, scope: SCOPE, eventId, updatedAt: now() }).where(eq(productions.id, ID)).returning();
    await audit(ID, by, "production.updated", "production", ID, p, after);
  }
  if (crew && crew.status !== "removed") {
    const [after] = await db.update(productionMembers).set({ status: "removed" }).where(eq(productionMembers.id, crew.id)).returning();
    await audit(ID, by, "member.updated", "member", crew.id, crew, after);
  }
  const [p2] = await db.select().from(productions).where(eq(productions.id, ID)).limit(1);
  const [st2] = await db.select().from(stages).where(eq(stages.id, st.id)).limit(1);
  const [studio] = await db.select({ id: studios.id, eventId: studios.eventId, name: studios.name }).from(studios).where(eq(studios.id, studioId)).limit(1);
  const [crew2] = crew ? await db.select().from(productionMembers).where(eq(productionMembers.id, crew.id)).limit(1) : [];
  return { dry: false, productionId: ID, before, after: { orgId: p2.orgId, scope: p2.scope, eventId: p2.eventId, stage: { id: st2.id, studioId: st2.studioId }, studio, testCrew: crew2 ? { id: crew2.id, status: crew2.status } : null } };
}
