import { EarlyAccessInput, fieldProblems, type Kind } from './schema';

/**
 * The early-access flow (D-134), one question at a time. A business answers what's easy and about
 * the business first, and what's personal last; someone who books answers only what's needed. Each
 * step checks its own answers with the same rules as the server (schema.ts), so nothing is asked
 * twice and nothing wrong reaches the last step.
 */

export type StepId =
  'who' | 'business' | 'kind' | 'branches' | 'plan' | 'where' | 'name' | 'contact' | 'confirm';

export interface Step {
  id: StepId;
  /** The fields this step answers (the schema's names). */
  fields: readonly string[];
}

const STEPS: Record<Kind, readonly Step[]> = {
  business: [
    { id: 'who', fields: ['kind'] },
    { id: 'business', fields: ['businessName'] },
    { id: 'kind', fields: ['businessType'] },
    { id: 'branches', fields: ['branches'] },
    { id: 'plan', fields: ['planInterest'] },
    { id: 'where', fields: ['city', 'country'] },
    { id: 'name', fields: ['name'] },
    { id: 'contact', fields: ['email', 'whatsapp'] },
    { id: 'confirm', fields: ['consent'] },
  ],
  customer: [
    { id: 'who', fields: ['kind'] },
    { id: 'where', fields: ['city', 'country'] },
    { id: 'contact', fields: ['email', 'name'] },
    { id: 'confirm', fields: ['consent'] },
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
