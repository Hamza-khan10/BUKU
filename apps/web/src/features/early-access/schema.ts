import { zCountryCode, zText } from '@buku/validation';
import { z } from 'zod';

/**
 * Early access (D-134): people and businesses who want BUKU when it opens leave their details.
 * One set of rules for the form (instant feedback) and the server (authoritative). Text goes
 * through BUKU's text rules (no emoji, invisible or spoofing characters, normalised), so nothing
 * typed here can corrupt what's stored or show up as something else.
 */

export const KINDS = ['business', 'customer'] as const;
export type Kind = (typeof KINDS)[number];

/** How many branches (locations) a business has, in ranges people can answer without counting. */
// Split at 6, where Enterprise starts (D-146), and at 10 and 20 to size the bigger chains. Earlier
// sign-ups' '6-20' stays in the list's data (migrations/0002), but isn't offered any more.
export const BRANCHES = ['1', '2-5', '6-9', '10-20', '21+'] as const;

/** The plans BUKU will offer (D-134), and "not sure": what a business would consider. */
export const PLAN_INTEREST = [
  'starter',
  'essential',
  'professional',
  'network',
  'enterprise',
  'not_sure',
] as const;
export const PLAN_LABEL: Record<(typeof PLAN_INTEREST)[number], string> = {
  starter: 'Starter (free)',
  essential: 'Essential',
  professional: 'Professional',
  network: 'Network (2 to 5 branches)',
  enterprise: 'Enterprise (6 branches or more)',
  not_sure: 'Not sure yet',
};

/** The same as the API's: compared in lowercase, at most 254 characters. */
const zEmail = z
  .string()
  .trim()
  .max(254)
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a real email address.' }));

/** E.164, as the API stores phone numbers: "+" then 7 to 15 digits. Spaces and dashes are dropped. */
const zWhatsApp = z
  .string()
  .transform((v) => v.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'With the country code, like +92 300 1234567.'));

/** Where the visit came from (the link's tags), kept short and plain. */
const zTag = z
  .string()
  .trim()
  .max(80)
  .regex(/^[A-Za-z0-9._~+-]*$/, 'Not a tag.')
  .optional();

const common = {
  email: zEmail,
  city: zText({ kind: 'title', min: 2, max: 80 }),
  country: zCountryCode,
  /** Saying yes to one email when BUKU opens; nothing is sent without it. */
  consent: z.literal(true, { message: 'Tick this so we can email you when BUKU opens.' }),
  source: zTag,
  utmSource: zTag,
  utmMedium: zTag,
  utmCampaign: zTag,
};

/** A business's own answers (the same rules wherever they're checked). */
const businessAnswers = {
  name: zText({ kind: 'personName', min: 2, max: 120 }),
  businessName: zText({ kind: 'title', min: 2, max: 160 }),
  businessType: zText({ kind: 'title', min: 2, max: 80 }),
  branches: z.enum(BRANCHES),
  whatsapp: zWhatsApp.optional(),
  planInterest: z.enum(PLAN_INTEREST),
};

export const EarlyAccessInput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('customer'),
    ...common,
    name: zText({ kind: 'personName', max: 120 }).optional(),
  }),
  z.strictObject({
    kind: z.literal('business'),
    ...common,
    ...businessAnswers,
  }),
]);
export type EarlyAccessInput = z.infer<typeof EarlyAccessInput>;

/**
 * Saved as you go (D-154). The start: who's joining, their email and their yes (to be emailed about
 * early access, and to have their answers kept as they go), with the bot check's token.
 */
export const DraftStart = z.strictObject({
  kind: z.enum(KINDS),
  email: zEmail,
  consent: common.consent,
  source: zTag,
  utmSource: zTag,
  utmMedium: zTag,
  utmCampaign: zTag,
  turnstileToken: z.string().max(2048).optional(),
});
export type DraftStart = z.infer<typeof DraftStart>;

/** The questions a draft can hold answers to (the step names; steps.ts orders them). */
export const DRAFT_STEPS = ['whatsapp', 'business', 'kind', 'branches', 'plan', 'where', 'name'] as const;

/**
 * Answers saved after the start, any of them, each checked as the finished form checks it, and the
 * question just answered. (A customer's name is optional and may be short; whether everything a
 * business needs is there is checked when it joins.)
 */
export const DraftAnswers = z
  .strictObject({
    name: zText({ kind: 'personName', min: 1, max: 120 }),
    businessName: businessAnswers.businessName,
    businessType: businessAnswers.businessType,
    branches: businessAnswers.branches,
    whatsapp: zWhatsApp,
    planInterest: businessAnswers.planInterest,
    city: common.city,
    country: common.country,
    step: z.enum(DRAFT_STEPS),
  })
  .partial();
export type DraftAnswers = z.infer<typeof DraftAnswers>;

/** The request the form sends: the details, and the bot check's token. */
export const EarlyAccessRequest = z.strictObject({
  details: z.unknown(),
  turnstileToken: z.string().max(2048).optional(),
});

/** Field → the first problem with it, in plain words, for showing next to each field. */
export function fieldProblems(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    out[key] ??= plainWords(issue);
  }
  return out;
}

function plainWords(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'too_small':
      return Number(issue.minimum) <= 1
        ? 'This is needed.'
        : `At least ${String(issue.minimum)} characters, please.`;
    case 'too_big':
      return `At most ${String(issue.maximum)} characters, please.`;
    case 'invalid_type':
      return 'This is needed.';
    case 'invalid_value':
      return issue.message.startsWith('Tick') ? issue.message : 'Choose one of these.';
    default:
      return issue.message;
  }
}
