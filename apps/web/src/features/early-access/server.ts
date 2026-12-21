import 'server-only';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { DraftAnswers, DraftStart } from './draft-schema';
import type { EarlyAccessInput, Kind } from './schema';

/**
 * Early access on the server (D-134). Signups are kept in Cloudflare D1 (D-135), which only this
 * website's own Worker can reach (its DB binding: no key travels anywhere), in one table whose
 * own checks repeat the website's (migrations/0001_waitlist.sql). A bot check (Cloudflare
 * Turnstile) comes first. The visitor's address is never stored, only a keyed hash of it, to
 * slow down repeats from one place.
 */

export interface EarlyAccessSettings {
  turnstileSiteKey: string;
  turnstileSecret: string;
  hashSecret: string;
}

/**
 * The settings, or 'test' for the in-memory store (development and the browser tests only:
 * switched on by EARLY_ACCESS_TEST_STORE, refused on the live site), or null: not available.
 * (On Workers, OpenNext puts the Worker's variables and secrets in process.env.)
 */
export function earlyAccessSettings(): EarlyAccessSettings | 'test' | null {
  const e = process.env;
  const settings = {
    turnstileSiteKey: e.TURNSTILE_SITE_KEY?.trim() ?? '',
    turnstileSecret: e.TURNSTILE_SECRET_KEY?.trim() ?? '',
    hashSecret: e.EARLY_ACCESS_HASH_SECRET?.trim() ?? '',
  };
  if (Object.values(settings).every(Boolean) && settings.hashSecret.length >= 32) return settings;
  if (e.EARLY_ACCESS_TEST_STORE === 'true' && !liveSite()) return 'test';
  return null;
}

/** The live site: Vercel's production, or the Worker on Cloudflare (wrangler.jsonc says so). */
const liveSite = () => process.env.VERCEL_ENV === 'production' || process.env.BUKU_SITE_ENV === 'production';

/** A keyed hash of the visitor's address: repeats can be counted, the address can't be read back. */
export function hashAddress(ip: string, secret: string): string {
  return createHmac('sha256', secret).update(ip).digest('hex');
}

/** Cloudflare's answer to "was this a person?": the token is used once, for this form only. */
export async function passedBotCheck(
  secret: string,
  token: string | undefined,
  ip: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set('remoteip', ip);
  try {
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return false;
    const answer = (await res.json()) as { success?: unknown; action?: unknown };
    return answer.success === true && (answer.action === undefined || answer.action === 'early_access');
  } catch {
    return false;
  }
}

export type Outcome = 'joined' | 'already' | 'slow_down';

/** The part of D1's API used here (a Worker's D1Database has it; the tests give SQLite's). */
export interface Db {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T>(): Promise<T | null>;
      run(): Promise<{ meta: { changes: number } }>;
    };
  };
}

declare global {
  interface CloudflareEnv {
    /** The early-access list (wrangler.jsonc). */
    DB?: Db;
  }
}

/** The Worker's D1 database, or null where the site isn't running on Workers (Vercel, `next start`). */
export async function waitlistDb(): Promise<Db | null> {
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    const { env } = await getCloudflareContext({ async: true });
    return env.DB ?? null;
  } catch {
    return null;
  }
}

/** Five signups an hour from one address: enough for a family or an office, not a script. */
const PER_ADDRESS_PER_HOUR = 5;

/**
 * Keep a signup: one row per email and kind (a second time changes nothing), and from one address
 * at most five an hour. Dates are kept as ISO text, which sorts as time does.
 */
export async function saveSignup(
  db: Db,
  input: EarlyAccessInput,
  ipHash: string | null,
  now = new Date(),
): Promise<Outcome> {
  if (ipHash) {
    const since = new Date(now.getTime() - 3_600_000).toISOString();
    const recent = await db
      .prepare('SELECT count(*) AS n FROM waitlist WHERE ip_hash = ?1 AND created_at > ?2')
      .bind(ipHash, since)
      .first<{ n: number }>();
    if ((recent?.n ?? 0) >= PER_ADDRESS_PER_HOUR) return 'slow_down';
  }
  const business = input.kind === 'business' ? input : null;
  const result = await db
    .prepare(
      `INSERT INTO waitlist (email, kind, name, business_name, business_type, branches, city, country, whatsapp,
         plan_interest, source, utm_source, utm_medium, utm_campaign, ip_hash, consent_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)
       ON CONFLICT (email, kind) DO NOTHING`,
    )
    .bind(
      input.email,
      input.kind,
      input.name ?? null,
      business?.businessName ?? null,
      business?.businessType ?? null,
      business?.branches ?? null,
      input.city,
      input.country,
      business?.whatsapp ?? null,
      business?.planInterest ?? null,
      input.source ?? null,
      input.utmSource ?? null,
      input.utmMedium ?? null,
      input.utmCampaign ?? null,
      ipHash,
      now.toISOString(),
    )
    .run();
  return result.meta.changes > 0 ? 'joined' : 'already';
}

/** The browser tests' store: the same rules, kept in memory. */
const testRows = new Map<string, number>();
const testAddresses = new Map<string, number[]>();

export function saveToTestStore(input: EarlyAccessInput, ipHash: string | null, now = Date.now()): Outcome {
  if (ipHash) {
    const recent = (testAddresses.get(ipHash) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= PER_ADDRESS_PER_HOUR) return 'slow_down';
    testAddresses.set(ipHash, [...recent, now]);
  }
  const key = `${input.kind}:${input.email}`;
  if (testRows.has(key)) return 'already';
  testRows.set(key, now);
  return 'joined';
}

// ── Saved as you go (D-154) ────────────────────────────────────────────────────────────────────

/** Unfinished signups are kept this long after their last answer, then deleted. */
export const DRAFT_DAYS = 30;
const DAY = 86_400_000;

/** A visitor's draft key: 256 random bits, kept only in their browser (a private cookie). */
export const newDraftKey = () => randomBytes(32).toString('base64url');
/** What's stored instead of the key: its SHA-256, so the table alone can't continue anyone's draft. */
export const draftKeyHash = (key: string) => createHash('sha256').update(key).digest('hex');

export type DraftOutcome = 'started' | 'slow_down';

/**
 * Start saving a visitor's answers: their email, who they are, their yes and where they came from.
 * Drafts past their time are deleted first; a key that already had a draft (someone starting again)
 * replaces it; from one address at most five starts an hour.
 */
export async function startDraft(
  db: Db,
  start: Omit<DraftStart, 'turnstileToken'>,
  key: string,
  previousKey: string | null,
  ipHash: string | null,
  now = new Date(),
): Promise<DraftOutcome> {
  await db
    .prepare('DELETE FROM waitlist_drafts WHERE updated_at < ?1')
    .bind(new Date(now.getTime() - DRAFT_DAYS * DAY).toISOString())
    .run();
  if (previousKey)
    await db.prepare('DELETE FROM waitlist_drafts WHERE key_hash = ?1').bind(draftKeyHash(previousKey)).run();
  if (ipHash) {
    const since = new Date(now.getTime() - 3_600_000).toISOString();
    const recent = await db
      .prepare('SELECT count(*) AS n FROM waitlist_drafts WHERE ip_hash = ?1 AND created_at > ?2')
      .bind(ipHash, since)
      .first<{ n: number }>();
    if ((recent?.n ?? 0) >= PER_ADDRESS_PER_HOUR) return 'slow_down';
  }
  const at = now.toISOString();
  await db
    .prepare(
      `INSERT INTO waitlist_drafts (key_hash, email, kind, step, source, utm_source, utm_medium, utm_campaign,
         ip_hash, consent_at, created_at, updated_at)
       VALUES (?1, ?2, ?3, 'contact', ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?9)`,
    )
    .bind(
      draftKeyHash(key),
      start.email,
      start.kind,
      start.source ?? null,
      start.utmSource ?? null,
      start.utmMedium ?? null,
      start.utmCampaign ?? null,
      ipHash,
      at,
    )
    .run();
  return 'started';
}

/** Add answers to a draft (merged into those already there); false if the key has no draft. */
export async function saveDraftAnswers(db: Db, key: string, answers: DraftAnswers, now = new Date()) {
  const { step, ...given } = answers;
  const result = await db
    .prepare(
      `UPDATE waitlist_drafts SET answers = json_patch(answers, ?2), step = coalesce(?3, step), updated_at = ?4
       WHERE key_hash = ?1`,
    )
    .bind(draftKeyHash(key), JSON.stringify(given), step ?? null, now.toISOString())
    .run();
  return result.meta.changes > 0;
}

/** Whether this key has a draft (it passed the bot check when it started). */
export async function hasDraft(db: Db, key: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS found FROM waitlist_drafts WHERE key_hash = ?1')
    .bind(draftKeyHash(key))
    .first<{ found: number }>();
  return row !== null;
}

/**
 * The signup is on the list: its draft goes, and any other unfinished one for the same email and
 * kind (one whose cookie was lost or blocked), so nobody already on the list is chased to finish.
 */
export async function finishDraft(db: Db, key: string | null, email: string, kind: Kind): Promise<void> {
  await db
    .prepare('DELETE FROM waitlist_drafts WHERE key_hash = ?1 OR (email = ?2 AND kind = ?3)')
    .bind(key ? draftKeyHash(key) : '', email, kind)
    .run();
}

/** The browser tests' drafts: the same rules, kept in memory. */
const testDrafts = new Map<
  string,
  { email: string; kind: Kind; answers: Record<string, string>; step: string; created: number }
>();

export const testDraftStore = {
  start(
    key: string,
    who: { email: string; kind: Kind },
    previousKey: string | null,
    ipHash: string | null,
    now = Date.now(),
  ): DraftOutcome {
    if (previousKey) testDrafts.delete(draftKeyHash(previousKey));
    if (ipHash) {
      const recent = (testAddresses.get(`draft:${ipHash}`) ?? []).filter((t) => now - t < 3_600_000);
      if (recent.length >= PER_ADDRESS_PER_HOUR) return 'slow_down';
      testAddresses.set(`draft:${ipHash}`, [...recent, now]);
    }
    testDrafts.set(draftKeyHash(key), { ...who, answers: {}, step: 'contact', created: now });
    return 'started';
  },
  save(key: string, answers: DraftAnswers): boolean {
    const draft = testDrafts.get(draftKeyHash(key));
    if (!draft) return false;
    const { step, ...given } = answers;
    Object.assign(draft.answers, given);
    if (step) draft.step = step;
    return true;
  },
  has: (key: string) => testDrafts.has(draftKeyHash(key)),
  finish(key: string | null, email: string, kind: Kind) {
    if (key) testDrafts.delete(draftKeyHash(key));
    for (const [hash, draft] of testDrafts)
      if (draft.email === email && draft.kind === kind) testDrafts.delete(hash);
  },
};
