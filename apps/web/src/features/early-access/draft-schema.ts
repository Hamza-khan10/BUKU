import 'server-only';
import { zText } from '@buku/validation';
import { z } from 'zod';
import { businessAnswers, common, KINDS, zEmail, zTag, zWhatsApp } from './schema';

// Only the server checks drafts: kept out of schema.ts so the form's page doesn't carry them.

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
