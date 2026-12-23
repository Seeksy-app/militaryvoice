import { sql } from "drizzle-orm";
import { db, inTransaction } from "./storage.js";

/**
 * Jobs whose state is kept in a setting. The worker has several lanes that ask at the same moment, so a job is taken in one
 * statement: the setting changes only if it still says what the caller read (23 Dec 2026, when two lanes took episode 318).
 */
export type Tx = Parameters<Parameters<typeof inTransaction>[0]>[0];
type Runs = Pick<Tx, "execute">;

/** A setting as the database has it now. `hold`: inside a transaction, nobody else can change it until we're done. */
export async function readSetting(on: Runs, key: string, hold = false): Promise<string> {
  const rows = (await on.execute(hold ? sql`select value from site_settings where key = ${key} for update` : sql`select value from site_settings where key = ${key}`)) as unknown as { value: string | null }[];
  return rows[0]?.value ?? "";
}
export const writeSetting = (on: Runs, key: string, value: string) =>
  on.execute(sql`insert into site_settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value`);

/** Changes the setting only if it still says `was` ("": not set yet). True for the one caller that got it. */
export async function takeSetting(key: string, was: string, next: string): Promise<boolean> {
  const rows = (await db.execute(sql`
    insert into site_settings (key, value) select ${key}::text, ${next}::text where ${was}::text = '' or exists (select 1 from site_settings where key = ${key})
    on conflict (key) do update set value = excluded.value where site_settings.value = ${was}
    returning key`)) as unknown as unknown[];
  return rows.length > 0;
}
