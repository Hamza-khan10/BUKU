import { EarlyAccessInput, fieldProblems, type Kind } from './schema';

/**
 * The early-access flow (D-134, D-154), one question at a time. First who's joining, then their email
 * and their yes: from there every answer is saved as it's given, so someone who stops halfway can be
 * helped to finish. A business then answers about the business; someone who books, only where they
 * are. Each step checks its own answers with the same rules as the server (schema.ts).
 */

export type StepId =
  'who' | 'contact' | 'whatsapp' | 'business' | 'kind' | 'branches' | 'plan' | 'where' | 'name';

export interface Step {
  id: StepId;
  /** The fields this step answers (the schema's names). */
  fields: readonly string[];
}

const STEPS: Record<Kind, readonly Step[]> = {
  business: [
    { id: 'who', fields: ['kind'] },
    { id: 'contact', fields: ['email', 'consent'] },
    { id: 'whatsapp', fields: ['whatsapp'] },
    { id: 'business', fields: ['businessName'] },
    { id: 'kind', fields: ['businessType'] },
    { id: 'branches', fields: ['branches'] },
    { id: 'plan', fields: ['planInterest'] },
    { id: 'where', fields: ['city', 'country'] },
    { id: 'name', fields: ['name'] },
  ],
  customer: [
    { id: 'who', fields: ['kind'] },
    { id: 'contact', fields: ['email', 'consent'] },
    { id: 'where', fields: ['city', 'country'] },
    { id: 'name', fields: ['name'] },
  ],
};

export const stepsFor = (kind: Kind): readonly Step[] => STEPS[kind];

export type Values = Record<string, string>;

export interface Tags {
  source?: string | undefined;
  utmSource?: string | undefined;
  utmMedium?: string | undefined;
  utmCampaign?: string | undefined;
}

/** What the form sends: only the fields this kind is asked, and optional ones only when filled. */
export function detailsOf(kind: Kind, values: Values, consent: boolean, tags: Tags): Record<string, unknown> {
  const out: Record<string, unknown> = {
    kind,
    email: values.email ?? '',
    city: values.city ?? '',
    country: values.country ?? '',
    consent,
    ...(values.name?.trim() && { name: values.name }),
    ...Object.fromEntries(Object.entries(tags).filter(([, v]) => v)),
  };
  if (kind === 'business')
    Object.assign(out, {
      name: values.name ?? '',
      businessName: values.businessName ?? '',
      businessType: values.businessType ?? '',
      branches: values.branches,
      planInterest: values.planInterest,
      ...(values.whatsapp?.trim() && { whatsapp: values.whatsapp }),
    });
  return out;
}

/**
 * The problems with one step's answers (field → plain words), by the server's own rules. The whole
 * form is checked and only this step's fields are kept: later steps aren't answered yet.
 */
export function stepProblems(
  step: Step,
  kind: Kind,
  values: Values,
  consent: boolean,
  tags: Tags,
): Record<string, string> {
  const parsed = EarlyAccessInput.safeParse(detailsOf(kind, values, consent, tags));
  if (parsed.success) return {};
  const all = fieldProblems(parsed.error);
  return Object.fromEntries(Object.entries(all).filter(([field]) => step.fields.includes(field)));
}

/** The first step that asks for any of these fields (for problems the server sends back). */
export function stepOf(kind: Kind, fields: readonly string[]): number {
  const i = STEPS[kind].findIndex((s) => s.fields.some((f) => fields.includes(f)));
  return i === -1 ? STEPS[kind].length - 1 : i;
}

/** What a step saves once answered (nothing before the email: that starts the saving). */
export function answersOf(step: Step, values: Values): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of step.fields) {
    const value = values[field]?.trim();
    if (value && field !== 'kind' && field !== 'email' && field !== 'consent') out[field] = value;
  }
  return out;
}
