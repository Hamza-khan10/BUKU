'use client';

import { ArrowLeft, CalendarCheck, CircleCheck, Store } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import Script from 'next/script';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import type { Option } from '@/features/manage/setup';
import { PlacePreview } from '@/features/marketing/components/place-preview';
import { ENTERPRISE, LAUNCH_PLANS, type PlanId } from '@/features/pricing/launch-plans';
import { cn } from '@/lib/cn';
import { KINDS_OF_BUSINESS } from '../kinds';
import { BRANCHES, EarlyAccessInput, fieldProblems, PLAN_INTEREST, type Kind } from '../schema';
import { detailsOf, stepOf, stepProblems, stepsFor, type Tags, type Values } from '../steps';
import { StepProgress } from './progress';

export type { Tags } from '../steps';

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id?: string): void;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const BRANCH_LABEL: Record<(typeof BRANCHES)[number], string> = {
  '1': 'One',
  '2-5': '2 to 5',
  '6-9': '6 to 9',
  '10-20': '10 to 20',
  '21+': 'More than 20',
};

/** Each plan as the pricing page names it (launch-plans.ts), so the answers say the same thing. */
const PLAN: Record<(typeof PLAN_INTEREST)[number], { name: string; detail: string }> = {
  ...(Object.fromEntries(LAUNCH_PLANS.map((p) => [p.id, { name: p.name, detail: p.forWhom }])) as Record<
    PlanId,
    { name: string; detail: string }
  >),
  enterprise: { name: 'Enterprise', detail: `For ${String(ENTERPRISE.fromBranches)} branches or more` },
  not_sure: { name: 'Not sure yet', detail: 'Decide when BUKU opens' },
};

/** Who's signing up: a business first (that's who BUKU needs first), or someone who books. */
const WHO = [
  { value: 'business', label: 'I run a business', detail: 'Bookings and a walk-in queue', Icon: Store },
  {
    value: 'customer',
    label: 'I book appointments',
    detail: 'Book or queue from your phone',
    Icon: CalendarCheck,
  },
] as const;

/** "Something else": a kind of business the chips don't name, typed instead. */
const OTHER = 'other';

/*
 * Shape (globals.css): the form is a 16px panel; every field and choice inside it is 8px; buttons
 * and the one-tap answers are pills, as everywhere on the site.
 */
const PANEL = 'rounded-lg bg-surface p-5 shadow-soft ring-1 ring-line sm:p-8';
/** The question is the step's heading, and the label of its field where there's one field. */
const QUESTION =
  'text-[1.55rem] leading-[1.15] font-semibold tracking-[-0.03em] text-ink text-balance sm:text-[1.85rem]';
const HINT = 'text-[0.95rem] leading-relaxed text-ink-2';
const ROW = 'grid items-start gap-5 sm:grid-cols-2';
const CHIP = cn(
  'flex min-h-11 cursor-pointer touch-manipulation items-center justify-center rounded-full border px-4 text-center text-[0.95rem] font-medium select-none',
  'transition-[border-color,background-color,color,transform] duration-150 ease-(--ease-out) active:scale-[0.97]',
  'has-[:focus-visible]:border-focus has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-focus/15',
);
/** An answer with a line of detail under it (the plans), or a bigger one (who's joining). */
const CARD = cn(
  'flex cursor-pointer touch-manipulation rounded-sm border select-none transition-[border-color,background-color,box-shadow,transform] duration-150 ease-(--ease-out) active:scale-[0.98]',
  'has-[:focus-visible]:border-focus has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-focus/15',
);
const cardState = (chosen: boolean) =>
  chosen
    ? 'border-brand bg-brand-soft/45 shadow-[inset_0_0_0_1px_var(--brand)]'
    : 'border-control bg-surface hover:border-ink-3';
const chipState = (chosen: boolean) =>
  chosen ? 'border-brand bg-brand text-on-brand' : 'border-control bg-surface text-ink hover:border-ink-3';

/** A short pause after a tapped answer, so the choice is seen before the next question. */
const ADVANCE_MS = 220;

/**
 * The early-access form (D-134), one question at a time: who's joining, then, for a business, the
 * easy questions about the business before the personal ones, with the progress shown and the
 * page taking shape beside it. Each answer is checked as the server checks it before moving on.
 * The bot check (Cloudflare Turnstile, when the site has one) comes on the last step, so its token
 * is fresh when it's sent. Done, it says so plainly, the same whether or not the email was already
 * on the list.
 */
export function EarlyAccessForm({
  siteKey,
  nonce,
  initialKind,
  initialPlan = 'not_sure',
  initialBusiness,
  initialBranches = '1',
  initialCountry,
  countries,
  tags,
  intro,
  points,
}: {
  siteKey: string | null;
  nonce: string | undefined;
  initialKind: Kind;
  /** The plan someone chose on the pricing page, if they came from there. */
  initialPlan?: (typeof PLAN_INTEREST)[number] | undefined;
  /** The name and kind typed into "See your place on BUKU", already checked by the page. */
  initialBusiness?: { name?: string | undefined; type?: string | undefined };
  /** How many branches, when the pricing page's Enterprise band sent them here. */
  initialBranches?: (typeof BRANCHES)[number] | undefined;
  initialCountry: string;
  /** Countries by name, named on the server (the browser's names can differ: see countryOptions). */
  countries: Option[];
  tags: Tags;
  /** The page's heading and lead, beside (or above) the form. */
  intro: ReactNode;
  /** What joining gets you: beside the form, until a business's own page can show instead. */
  points: ReactNode;
}) {
  const reduce = useReducedMotion();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [values, setValues] = useState<Values>({
    country: initialCountry,
    branches: initialBranches,
    planInterest: initialPlan,
    ...(initialBusiness?.name && { businessName: initialBusiness.name }),
    ...(initialBusiness?.type && { businessType: initialBusiness.type }),
  });
  const [otherKind, setOtherKind] = useState(
    Boolean(initialBusiness?.type) && !KINDS_OF_BUSINESS.some((k) => k === initialBusiness?.type),
  );
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string } | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  /** Counts "Something else" choices: each one moves the focus to the field to type the kind in. */
  const [typeOther, setTypeOther] = useState(0);
  /** What a screen reader hears when the question changes (nothing on page load). */
  const [announce, setAnnounce] = useState('');
  const token = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** Only after someone has moved does a new question take the focus (never on page load). */
  const moved = useRef(false);
  /** A tap or click chose this answer (a keyboard user moves on with Continue, not on arrowing). */
  const tapped = useRef(false);
  const advance = useRef<number | null>(null);
  const formId = useId();

  const steps = stepsFor(kind);
  const step = steps[Math.min(index, steps.length - 1)]!;
  const last = index === steps.length - 1;

  // The bot check needs this page's own security policy, which a browser applies only to a page it
  // loads fresh. The proxy makes every visit here a fresh load; if one still arrived in-app (the
  // document was first loaded elsewhere), load it again so the check can work.
  useEffect(() => {
    if (!siteKey) return;
    const first = performance.getEntriesByType('navigation')[0];
    if (first && new URL(first.name).pathname !== window.location.pathname) window.location.reload();
  }, [siteKey]);

  // The new question takes the focus: its field, or its chosen answer, or its first answer.
  useEffect(() => {
    if (!moved.current) return;
    const frame = requestAnimationFrame(() => {
      const here = stage.current?.querySelector<HTMLElement>(`[data-step="${step.id}"]`);
      const target =
        here?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
        here?.querySelector<HTMLElement>('[data-first]') ??
        here?.querySelector<HTMLElement>('input:checked') ??
        here?.querySelector<HTMLElement>('input, select');
      // On a phone, a long answer list can leave the card's top above the screen: bring it back.
      const card = stage.current?.closest('form');
      if (card && card.getBoundingClientRect().top < 72)
        card.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [index, step.id, reduce]);

  useEffect(() => {
    if (typeOther)
      stage.current?.querySelector<HTMLElement>('input[name="businessType"][type="text"]')?.focus();
  }, [typeOther]);

  // The bot check, on the last step only: rendered when it's reached, removed when it's left, so
  // the token is always fresh (one is good for five minutes, and for one try).
  useEffect(() => {
    if (!siteKey || step.id !== 'confirm' || !scriptReady || !box.current || !window.turnstile) return;
    const api = window.turnstile;
    const id = api.render(box.current, {
      sitekey: siteKey,
      action: 'early_access',
      theme: 'auto',
      size: 'flexible',
      callback: (t: string) => {
        token.current = t;
        setProblem(null);
      },
      'expired-callback': () => {
        token.current = null;
      },
    });
    return () => {
      token.current = null;
      api.remove(id);
    };
  }, [siteKey, step.id, scriptReady]);

  useEffect(
    () => () => {
      if (advance.current) window.clearTimeout(advance.current);
    },
    [],
  );

  const set = (key: string, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors(({ [key]: _gone, ...rest }) => rest);
  };

  const go = useCallback((to: number, dir: 1 | -1) => {
    if (advance.current) window.clearTimeout(advance.current);
    moved.current = true;
    setDirection(dir);
    setProblem(null);
    setIndex(to);
    setAnnounce(`Step ${String(to + 1)}`);
  }, []);

  /** Check this step's answers; on, if they're right; else the problems, and the first one focused. */
  const next = (answers: Values = values) => {
    const found = stepProblems(step, kind, answers, consent, tags);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      requestAnimationFrame(() =>
        stage.current?.querySelector<HTMLElement>(`[data-step="${step.id}"] [aria-invalid="true"]`)?.focus(),
      );
      return;
    }
    setErrors({});
    go(index + 1, 1);
  };

  /**
   * A tapped or clicked answer moves on by itself, after a beat (also when it was already chosen);
   * one chosen with the keyboard waits for Continue, so arrowing through the answers never jumps.
   * The press marks it (pointer down), the click that follows acts on it.
   */
  const onTap = (e: PointerEvent) => {
    tapped.current = e.button === 0;
  };
  const afterTap = (then: () => void) => {
    if (!tapped.current) return;
    tapped.current = false;
    if (advance.current) window.clearTimeout(advance.current);
    advance.current = window.setTimeout(then, reduce ? 0 : ADVANCE_MS);
  };

  const submit = async () => {
    setProblem(null);
    const parsed = EarlyAccessInput.safeParse(detailsOf(kind, values, consent, tags));
    if (!parsed.success) {
      const found = fieldProblems(parsed.error);
      setErrors(found);
      const at = stepOf(kind, Object.keys(found));
      if (at !== index) go(at, -1);
      return;
    }
    if (siteKey && !token.current) {
      setProblem('The check above the button is still running. Try again in a moment.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/early-access', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-buku-csrf': '1' },
        body: JSON.stringify({ details: parsed.data, turnstileToken: token.current ?? undefined }),
      });
      if (res.ok) {
        setDone({ email: parsed.data.email });
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string; fields?: Record<string, string> };
      } | null;
      if (body?.error?.fields) {
        setErrors(body.error.fields);
        const at = stepOf(kind, Object.keys(body.error.fields));
        if (at !== index) go(at, -1);
      }
      setProblem(body?.error?.message ?? 'That didn’t go through. Please try again.');
      // A token is good for one try: a fresh check for the next.
      token.current = null;
      if (box.current) window.turnstile?.reset();
    } catch {
      setProblem('We couldn’t reach BUKU. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (last) void submit();
    else next();
  };

  const business = kind === 'business';
  const showPlace = business && index > 0;
  const place = (
    <PlacePreview name={values.businessName ?? ''} kind={values.businessType ?? ''} city={values.city} />
  );

  if (done)
    return (
      <Layout intro={intro} aside={business ? place : points} after={null}>
        <div role="status" className={cn(PANEL, 'flex flex-col items-start gap-4')}>
          <span aria-hidden className="grid size-11 place-items-center rounded-full bg-ok-soft text-ok">
            <CircleCheck className="size-6" />
          </span>
          <h2 className="type-heading">You’re on the list</h2>
          <p className="text-ink-2">
            We’ll email <span className="font-semibold text-ink">{done.email}</span> when BUKU opens
            {values.city?.trim() ? ` in ${values.city.trim()}` : ''}.
            {business && ' We’ll also get in touch to help you set up.'}
          </p>
        </div>
      </Layout>
    );

  // ── The questions ──────────────────────────────────────────────────────────────────────────
  const text = (
    key: string,
    label: ReactNode,
    opts: {
      question?: boolean;
      required?: boolean;
      hint?: ReactNode;
      placeholder?: string;
      type?: string;
      autoComplete?: string;
      maxLength: number;
      inputMode?: 'email' | 'tel' | 'text';
      first?: boolean;
    },
  ) => (
    <Field
      label={label}
      labelClassName={opts.question ? QUESTION : undefined}
      hint={opts.hint}
      required={opts.required}
      optionalLabel={!opts.question}
      error={errors[key]}
      className={opts.question ? 'gap-3' : undefined}
    >
      <Input
        name={key}
        value={values[key] ?? ''}
        onChange={(e) => set(key, e.target.value)}
        type={opts.type ?? 'text'}
        autoComplete={opts.autoComplete ?? 'off'}
        maxLength={opts.maxLength}
        inputMode={opts.inputMode}
        placeholder={opts.placeholder}
        required={opts.required}
        data-first={opts.first ? '' : undefined}
        spellCheck={opts.type === 'email' || opts.type === 'tel' ? false : undefined}
        className={opts.question ? 'h-14 text-[1.05rem]' : undefined}
      />
    </Field>
  );

  const heading = (question: ReactNode, hint?: ReactNode) => (
    <div className="flex flex-col gap-2">
      <h2 className={QUESTION}>{question}</h2>
      {hint && <p className={HINT}>{hint}</p>}
    </div>
  );

  /** One-tap answers: radios, so arrows move between them and a screen reader hears "1 of 5". */
  const chips = <T extends string>(
    key: string,
    question: ReactNode,
    hint: ReactNode,
    options: readonly { value: T; label: ReactNode; detail?: ReactNode }[],
    layout: 'wrap' | 'grid',
    chosen: (value: T) => boolean,
    onPick: (value: T) => void,
    shownError: string | undefined = errors[key],
  ) => (
    <fieldset
      className="flex min-w-0 flex-col gap-5"
      aria-describedby={shownError ? `${formId}-${key}-error` : undefined}
    >
      {/* A rendered legend sits outside the fieldset's flex layout: its own margin spaces it. */}
      <legend className={cn(QUESTION, 'p-0', hint ? 'mb-2' : 'mb-5')}>{question}</legend>
      {hint && <p className={HINT}>{hint}</p>}
      <div className={layout === 'grid' ? 'grid grid-cols-2 gap-2.5' : 'flex flex-wrap gap-2.5'}>
        {options.map((o) => {
          const on = chosen(o.value);
          return (
            <label
              key={o.value}
              onPointerDown={onTap}
              className={cn(
                layout === 'grid'
                  ? cn(
                      CARD,
                      'min-h-14 flex-col items-start justify-center px-4 py-2.5 text-left',
                      cardState(on),
                    )
                  : cn(CHIP, chipState(on)),
              )}
            >
              <input
                type="radio"
                name={key}
                value={o.value}
                checked={on}
                onChange={() => onPick(o.value)}
                onClick={() => {
                  if (o.value === OTHER) tapped.current = false;
                  else afterTap(() => next({ ...values, [key]: o.value }));
                }}
                className="sr-only"
              />
              {layout === 'grid' ? (
                <>
                  <span className="text-[0.95rem] font-semibold text-ink">{o.label}</span>
                  {o.detail && <span className="text-[0.82rem] text-ink-2">{o.detail}</span>}
                </>
              ) : (
                o.label
              )}
            </label>
          );
        })}
      </div>
      {shownError && (
        <p id={`${formId}-${key}-error`} className="text-sm font-medium text-danger">
          {shownError}
        </p>
      )}
    </fieldset>
  );

  const country = (
    <Field label="Country" required error={errors.country}>
      <Select name="country" value={values.country} onChange={(e) => set('country', e.target.value)}>
        {countries.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </Select>
    </Field>
  );

  let question: ReactNode;
  switch (step.id) {
    case 'who':
      question = (
        <fieldset className="flex min-w-0 flex-col gap-5">
          <legend className={cn(QUESTION, 'mb-2 p-0')}>Who’s joining?</legend>
          <p className={HINT}>A few quick questions, one at a time. It takes about a minute.</p>
          <div className="grid gap-2.5">
            {WHO.map(({ value, label, detail, Icon }) => {
              const chosen = kind === value;
              return (
                <label
                  key={value}
                  onPointerDown={onTap}
                  className={cn(CARD, 'min-h-16 items-center gap-3 px-3.5 py-3', cardState(chosen))}
                >
                  <input
                    type="radio"
                    name="kind"
                    value={value}
                    checked={chosen}
                    onChange={() => {
                      setKind(value);
                      setErrors({});
                    }}
                    onClick={() => afterTap(() => go(1, 1))}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-10 shrink-0 place-items-center rounded-[6px] transition-colors duration-200',
                      chosen ? 'bg-brand text-on-brand' : 'bg-sunken text-ink-2',
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold text-ink">{label}</span>
                    <span className="text-[0.85rem] leading-snug text-ink-2">{detail}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      );
      break;
    case 'business':
      question = text('businessName', 'What’s your business called?', {
        question: true,
        required: true,
        autoComplete: 'organization',
        maxLength: 160,
        placeholder: 'Ali’s Barbershop',
        hint: 'The name people will see on BUKU.',
        first: true,
      });
      break;
    case 'kind':
      question = (
        <div className="flex flex-col gap-4">
          {chips(
            'businessType',
            'What kind of business is it?',
            null,
            [
              ...KINDS_OF_BUSINESS.map((k) => ({ value: k, label: k })),
              { value: OTHER, label: 'Something else' },
            ],
            'wrap',
            (v) => (v === OTHER ? otherKind : !otherKind && values.businessType === v),
            (v) => {
              if (v === OTHER) {
                if (!otherKind) set('businessType', '');
                setOtherKind(true);
                setTypeOther((n) => n + 1);
                return;
              }
              setOtherKind(false);
              set('businessType', v);
            },
            otherKind ? undefined : errors.businessType,
          )}
          {otherKind && (
            <Field label="Your kind of business" required error={errors.businessType}>
              <Input
                name="businessType"
                type="text"
                value={values.businessType ?? ''}
                onChange={(e) => set('businessType', e.target.value)}
                maxLength={80}
                autoComplete="off"
                placeholder="e.g. Tailor"
                required
              />
            </Field>
          )}
        </div>
      );
      break;
    case 'branches':
      question = chips(
        'branches',
        'How many branches do you have?',
        'Counting this one. A branch is a place customers come to.',
        BRANCHES.map((b) => ({ value: b, label: BRANCH_LABEL[b] })),
        'wrap',
        (v) => values.branches === v,
        (v) => set('branches', v),
      );
      break;
    case 'plan':
      question = chips(
        'planInterest',
        'Which plan would you consider?',
        'Prices are set at launch. Your answer helps us set them fairly.',
        PLAN_INTEREST.map((p) => ({ value: p, label: PLAN[p].name, detail: PLAN[p].detail })),
        'grid',
        (v) => values.planInterest === v,
        (v) => set('planInterest', v),
      );
      break;
    case 'where':
      question = (
        <div className="flex flex-col gap-6">
          {heading(
            business ? 'Where is it?' : 'Where are you?',
            business
              ? 'BUKU opens city by city. We’ll tell you the day it opens there.'
              : 'We’ll tell you the day BUKU opens near you.',
          )}
          <div className={ROW}>
            {text('city', 'City', {
              required: true,
              autoComplete: 'address-level2',
              maxLength: 80,
              first: true,
            })}
            {country}
          </div>
        </div>
      );
      break;
    case 'name':
      question = text('name', 'Who should we ask for?', {
        question: true,
        required: true,
        autoComplete: 'name',
        maxLength: 120,
        placeholder: 'Your name',
        hint: 'So we know who we’re talking to when we call to help you set up.',
        first: true,
      });
      break;
    case 'contact':
      question = (
        <div className="flex flex-col gap-6">
          {heading(
            'Where should we send your invite?',
            business
              ? 'An email the day BUKU opens, and a call to help you set up.'
              : 'One email the day BUKU opens. Nothing else unless you ask.',
          )}
          {business ? (
            <div className="flex flex-col gap-5">
              {text('email', 'Email', {
                required: true,
                type: 'email',
                inputMode: 'email',
                autoComplete: 'email',
                maxLength: 254,
                first: true,
              })}
              {text('whatsapp', 'WhatsApp number', {
                type: 'tel',
                inputMode: 'tel',
                autoComplete: 'tel',
                maxLength: 24,
                placeholder: '+92 300 1234567',
                hint: 'Only to help you set up.',
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {text('email', 'Email', {
                required: true,
                type: 'email',
                inputMode: 'email',
                autoComplete: 'email',
                maxLength: 254,
                first: true,
              })}
              {text('name', 'Your name', { autoComplete: 'name', maxLength: 120 })}
            </div>
          )}
        </div>
      );
      break;
    case 'confirm':
      question = (
        <div className="flex flex-col gap-6">
          {heading(
            'Last step',
            <>
              We’ll write to{' '}
              <span className="font-semibold [overflow-wrap:anywhere] text-ink">{values.email?.trim()}</span>{' '}
              the day BUKU opens{values.city?.trim() ? ` in ${values.city.trim()}` : ''}.
            </>,
          )}
          <div className="flex flex-col gap-1.5">
            <label className="flex cursor-pointer items-start gap-3 rounded-sm bg-sunken/60 p-4 text-[0.95rem] leading-relaxed text-ink-2">
              <input
                type="checkbox"
                name="consent"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  setErrors(({ consent: _gone, ...rest }) => rest);
                }}
                aria-invalid={errors.consent ? true : undefined}
                aria-describedby={errors.consent ? `${formId}-consent-error` : undefined}
                data-first=""
                className="mt-[0.25rem] size-[1.1rem] shrink-0 cursor-pointer accent-[var(--brand)]"
              />
              <span>
                Email me when BUKU opens{business ? ', and contact me to help set up my business' : ''}. I can
                ask to be removed at any time (
                <Link href="/legal/privacy#early-access" className="font-medium text-brand-ink underline">
                  privacy
                </Link>
                ).
              </span>
            </label>
            {errors.consent && (
              <p id={`${formId}-consent-error`} className="pl-1 text-sm font-medium text-danger">
                {errors.consent}
              </p>
            )}
          </div>
          {siteKey && <div ref={box} className="min-h-[65px]" />}
        </div>
      );
      break;
  }

  const offset = reduce ? 0 : 28;
  return (
    <Layout intro={intro} aside={showPlace ? place : points} after={points}>
      <form
        noValidate
        onSubmit={onSubmit}
        className={cn(PANEL, 'flex scroll-mt-24 flex-col gap-7 overflow-hidden')}
      >
        <StepProgress step={index + 1} of={steps.length} />
        <p className="sr-only" aria-live="polite">
          {announce && `${announce} of ${String(steps.length)}`}
        </p>

        <div ref={stage} className="relative min-h-[17rem]">
          <AnimatePresence mode="popLayout" initial={false} custom={direction}>
            <motion.div
              key={`${kind}-${step.id}`}
              data-step={step.id}
              custom={direction}
              variants={{
                enter: (dir: 1 | -1) => ({ x: dir * offset, opacity: 0 }),
                at: { x: 0, opacity: 1 },
                leave: (dir: 1 | -1) => ({ x: dir * -offset, opacity: 0 }),
              }}
              initial="enter"
              animate="at"
              exit="leave"
              transition={
                reduce
                  ? { duration: 0.15, ease: 'easeOut' }
                  : { x: { type: 'spring', bounce: 0, duration: 0.38 }, opacity: { duration: 0.2 } }
              }
            >
              {question}
            </motion.div>
          </AnimatePresence>
        </div>

        {siteKey && (
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
            nonce={nonce}
            onReady={() => setScriptReady(true)}
          />
        )}

        {problem && (
          <p role="alert" className="text-sm font-medium text-danger">
            {problem}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          {index > 0 ? (
            <Button type="button" variant="ghost" onClick={() => go(index - 1, -1)}>
              <ArrowLeft aria-hidden />
              Back
            </Button>
          ) : (
            <span />
          )}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={busy}
            className={last ? 'w-full sm:w-auto' : undefined}
          >
            {last ? 'Join the early-access list' : 'Continue'}
          </Button>
        </div>
      </form>
    </Layout>
  );
}

/**
 * The page around the form: the heading and lead, then (on wide screens, beside the form) the
 * business's page taking shape or what joining gets you; on phones the form comes straight after
 * the heading, and the rest after the form.
 */
function Layout({
  intro,
  aside,
  after,
  children,
}: {
  intro: ReactNode;
  aside: ReactNode;
  after: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
      <div className="flex flex-col gap-6 lg:sticky lg:top-28">
        {intro}
        <div className="hidden lg:block">{aside}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-10">
        {children}
        {after && <div className="lg:hidden">{after}</div>}
      </div>
    </div>
  );
}
