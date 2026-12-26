'use client';

import { CalendarCheck, Check, ChevronLeft, CircleAlert, Hand, Store } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import Script from 'next/script';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { LogoMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import type { Option } from '@/features/manage/setup';
import { ENTERPRISE, LAUNCH_PLANS, type PlanId } from '@/features/pricing/launch-plans';
import { cn } from '@/lib/cn';
import { BRANCHES, EarlyAccessInput, fieldProblems, PLAN_INTEREST, type Kind } from '../schema';
import { answersOf, detailsOf, stepOf, stepProblems, stepsFor, type Tags, type Values } from '../steps';
import { PhoneFrame } from './phone-frame';
import { HINT, QUESTION } from './screen-type';

/** The last screen, fetched when the last question is reached (joined.tsx). React's own `lazy`:
 * next/dynamic would bring its loader along, which weighs more than the screen saves. */
const Joined = lazy(() => import('./joined'));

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

/** The question is the screen's large title, and the label of its field where there's one field. */
const CHIP = cn(
  'flex min-h-11 cursor-pointer touch-manipulation items-center justify-center rounded-full border px-4 text-center text-[0.95rem] font-medium select-none',
  'transition-[border-color,background-color,color,transform] duration-150 ease-(--ease-out) active:scale-[0.96]',
  'has-[:focus-visible]:border-focus has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-focus/15',
);
const chipState = (chosen: boolean) =>
  chosen ? 'border-brand bg-brand text-on-brand' : 'border-control bg-surface text-ink hover:border-ink-3';
/** An answer with a line of detail under it (the plans), or a bigger one (who's joining). */
const CARD = cn(
  'flex cursor-pointer touch-manipulation rounded-sm border select-none transition-[border-color,background-color,box-shadow,transform] duration-150 ease-(--ease-out) active:scale-[0.98]',
  'has-[:focus-visible]:border-focus has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-focus/15',
);
const cardState = (chosen: boolean) =>
  chosen
    ? 'border-brand bg-brand-soft/45 shadow-[inset_0_0_0_1px_var(--brand)]'
    : 'border-control bg-surface hover:border-ink-3';

/** A short pause after a tapped answer, so the choice is seen before the next screen. */
const ADVANCE_MS = 220;

type Saving = 'off' | 'saving' | 'saved' | 'failed';

const post = (path: string, method: 'POST' | 'PATCH', body: unknown) =>
  fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-buku-csrf': '1' },
    body: JSON.stringify(body),
  });

/**
 * The early-access app (D-134, D-154): one screen at a time, like using BUKU on a phone. Who's
 * joining, then their email and their yes: from there each answer is saved as it's given (so if
 * they stop, BUKU can help them finish), with "Saved" in the top bar to say so. A business answers
 * about the business, someone who books only where they are. Each screen is checked as the server
 * checks it. The bot check (Cloudflare Turnstile, when the site has one) is on the email screen,
 * where saving starts. It's in a drawn phone on every device, scaled to fit (D-155).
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
  kinds,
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
  /** The directory's top-level categories (Beauty & Hair, Health & Medical…): the kinds offered. */
  kinds: readonly string[];
  tags: Tags;
  /** The page's heading and lead, beside (or above) the app. */
  intro: ReactNode;
  /** What joining gets you: beside the phone, or under the app on a phone. */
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
    Boolean(initialBusiness?.type) && !kinds.includes(initialBusiness?.type ?? ''),
  );
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string } | null>(null);
  const [saving, setSaving] = useState<Saving>('off');
  /** Who and which email a draft was started for (a change of either starts a new one). */
  const [startedWith, setStartedWith] = useState<string | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  /** The bot check wants a tick ("Verify you are human"): it shows above the button until then. */
  const [challenge, setChallenge] = useState(false);
  /** Counts "Something else" choices: each one moves the focus to the field to type the kind in. */
  const [typeOther, setTypeOther] = useState(0);
  /** What a screen reader hears when the screen changes (nothing on page load). */
  const [announce, setAnnounce] = useState('');
  /** Until the phone is first touched, a hint says it works. */
  const [touched, setTouched] = useState(false);
  const token = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** Only after someone has moved does a new question take the focus (never on page load). */
  const moved = useRef(false);
  /** A tap or click chose this answer (a keyboard user moves on with Continue, not on arrowing). */
  const tapped = useRef(false);
  const advance = useRef<number | null>(null);
  /** The saved answers couldn't be found when joining: the email screen's check finishes instead. */
  const rejoin = useRef(false);
  /** The last answer still being saved: joining waits for it, so the two never cross. */
  const pending = useRef<Promise<void>>(Promise.resolve());
  const formId = useId();

  const steps = stepsFor(kind);
  const step = steps[Math.min(index, steps.length - 1)]!;
  const last = index === steps.length - 1;
  const business = kind === 'business';

  // The bot check needs this page's own security policy, which a browser applies only to a page it
  // loads fresh. The proxy makes every visit here a fresh load; if one still arrived in-app (the
  // document was first loaded elsewhere), load it again so the check can work.
  useEffect(() => {
    if (!siteKey) return;
    const first = performance.getEntriesByType('navigation')[0];
    if (first && new URL(first.name).pathname !== window.location.pathname) window.location.reload();
  }, [siteKey]);

  // The new screen's question takes the focus: its field, or its chosen answer, or its first one.
  useEffect(() => {
    if (!moved.current) return;
    const frame = requestAnimationFrame(() => {
      const here = stage.current?.querySelector<HTMLElement>(`[data-step="${step.id}"]`);
      const target =
        here?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
        here?.querySelector<HTMLElement>('[data-first]') ??
        here?.querySelector<HTMLElement>('input:checked') ??
        here?.querySelector<HTMLElement>('input, select');
      // On a phone, a long screen can leave the app's top above the screen: bring it back.
      const app = stage.current?.closest('form');
      if (app && app.getBoundingClientRect().top < 72)
        app.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [index, step.id, reduce]);

  // The last question: the last screen starts loading, so it's there the moment they join.
  useEffect(() => {
    if (last) void import('./joined');
  }, [last]);

  useEffect(() => {
    if (typeOther)
      stage.current?.querySelector<HTMLElement>('input[name="businessType"][type="text"]')?.focus();
  }, [typeOther]);

  // The bot check, on the email screen only: rendered when it's reached, removed when it's left, so
  // the token is fresh when saving starts (one is good for five minutes, and for one try). It sits
  // just above the button, in full width, and is seen only when it needs a tick: most visitors pass
  // without one. Its light or dark follows the site's, not only the device's.
  useEffect(() => {
    if (!siteKey || step.id !== 'contact' || !scriptReady || !box.current || !window.turnstile) return;
    const api = window.turnstile;
    const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
    const id = api.render(box.current, {
      sitekey: siteKey,
      action: 'early_access',
      theme: dark ? 'dark' : 'light',
      size: 'flexible',
      appearance: 'interaction-only',
      callback: (t: string) => {
        token.current = t;
        setChallenge(false);
        setProblem(null);
      },
      'before-interactive-callback': () => setChallenge(true),
      'after-interactive-callback': () => setChallenge(false),
      'expired-callback': () => {
        token.current = null;
      },
      // Left too long without the tick: a fresh check, rather than one that can no longer pass.
      'timeout-callback': () => api.reset(id),
      'error-callback': () => {
        setProblem('The check couldn’t load. Reload the page, or try again in a minute.');
        return true;
      },
    });
    return () => {
      token.current = null;
      setChallenge(false);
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

  /** Save what a screen answered, without holding anyone up; "Saved" says it's done. */
  const save = (answers: Record<string, string>, stepId: string) => {
    if (!startedWith) return;
    setSaving('saving');
    pending.current = post('/api/early-access/draft', 'PATCH', { ...answers, step: stepId })
      .then((res) => setSaving(res.ok ? 'saved' : 'failed'))
      .catch(() => setSaving('failed'));
  };

  /** Start saving, from the email screen: the bot check's token, their email and their yes. */
  const start = async () => {
    const email = values.email?.trim().toLowerCase() ?? '';
    if (startedWith === `${kind} ${email}`) return true;
    if (siteKey && !token.current) {
      setProblem(
        challenge
          ? 'Tick the box above the button first.'
          : 'One moment: we’re still checking this browser. Try again in a second.',
      );
      return false;
    }
    setBusy(true);
    try {
      const res = await post('/api/early-access/draft', 'POST', {
        kind,
        email,
        consent,
        ...Object.fromEntries(Object.entries(tags).filter(([, v]) => v)),
        ...(token.current && { turnstileToken: token.current }),
      });
      if (res.ok) {
        setStartedWith(`${kind} ${email}`);
        setSaving('saved');
        return true;
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string; fields?: Record<string, string> };
      } | null;
      if (body?.error?.fields) setErrors(body.error.fields);
      setProblem(body?.error?.message ?? 'That didn’t go through. Please try again.');
      token.current = null;
      if (box.current) window.turnstile?.reset();
      return false;
    } catch {
      setProblem('We couldn’t reach BUKU. Check your connection and try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  /**
   * Join: everything checked once more, then onto the list (the saved answers go with it). With
   * `checked`, the email screen's fresh bot check goes too, for when the saved answers can't be found
   * (cookies blocked, or more than 30 days since the last answer).
   */
  const join = async (answers: Values, checked = false) => {
    const parsed = EarlyAccessInput.safeParse(detailsOf(kind, answers, consent, tags));
    if (!parsed.success) {
      const found = fieldProblems(parsed.error);
      setErrors(found);
      const at = stepOf(kind, Object.keys(found));
      if (at !== index) go(at, -1);
      return;
    }
    setBusy(true);
    try {
      await pending.current;
      const res = await post('/api/early-access', 'POST', {
        details: parsed.data,
        ...(checked && token.current && { turnstileToken: token.current }),
      });
      if (res.ok) {
        moved.current = true;
        setDone({ email: parsed.data.email });
        setAnnounce('You’re on the list');
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string; fields?: Record<string, string> };
      } | null;
      if (body?.error?.code === 'BOT_CHECK_FAILED') {
        // No saved answers to finish from: one more check, on the email screen, and Continue joins.
        rejoin.current = true;
        setStartedWith(null);
        setSaving('off');
        token.current = null;
        const contact = stepOf(kind, ['email']);
        if (contact === index) window.turnstile?.reset();
        else go(contact, -1);
        setProblem('One more check to finish. When it’s done, press Continue.');
        return;
      }
      if (body?.error?.fields) {
        setErrors(body.error.fields);
        const at = stepOf(kind, Object.keys(body.error.fields));
        if (at !== index) go(at, -1);
      }
      setProblem(body?.error?.message ?? 'That didn’t go through. Please try again.');
    } catch {
      setProblem('We couldn’t reach BUKU. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  /** Check this screen's answers; on, if they're right (saved as they go); else the problems. */
  const next = async (answers: Values = values) => {
    const found = stepProblems(step, kind, answers, consent, tags);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      requestAnimationFrame(() =>
        stage.current?.querySelector<HTMLElement>(`[data-step="${step.id}"] [aria-invalid="true"]`)?.focus(),
      );
      return;
    }
    setErrors({});
    if (step.id === 'contact' && rejoin.current) {
      if (siteKey && !token.current) {
        setProblem(
          challenge
            ? 'Tick the box above the button first.'
            : 'One moment: we’re still checking this browser. Try again in a second.',
        );
        return;
      }
      rejoin.current = false;
      await join(answers, true);
      return;
    }
    if (step.id === 'contact') {
      if (!(await start())) return;
    } else if (step.id !== 'who' && !last) save(answersOf(step, answers), step.id); // the last goes with joining
    if (last) await join(answers);
    else go(index + 1, 1);
  };

  /** An optional answer left out: nothing saved for it, on to the next. */
  const skip = () => {
    const cleared = { ...values };
    for (const field of step.fields) cleared[field] = '';
    setValues(cleared);
    setErrors({});
    if (last) void join(cleared);
    else go(index + 1, 1);
  };

  /**
   * A tapped or clicked answer moves on by itself, after a beat (also when it was already chosen);
   * one chosen with the keyboard waits for Continue, so arrowing through the answers never jumps.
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

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void next();
  };

  // ── The screens ────────────────────────────────────────────────────────────────────────────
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
        className={opts.question ? 'h-13 text-[1.05rem]' : undefined}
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
    /** wrap: short chips in a row; tiles: two even columns (long names); grid: cards with a line of detail. */
    layout: 'wrap' | 'tiles' | 'grid',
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
      <div className={layout === 'wrap' ? 'flex flex-wrap gap-2.5' : 'grid grid-cols-2 gap-2'}>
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
                      'min-h-[4.5rem] flex-col items-start justify-center px-3.5 py-2.5 text-left',
                      cardState(on),
                    )
                  : layout === 'tiles'
                    ? cn(
                        CARD,
                        'min-h-12 items-center px-3 py-2 text-left text-[0.9rem] leading-tight font-medium text-ink',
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
                  else afterTap(() => void next({ ...values, [key]: o.value }));
                }}
                className="sr-only"
              />
              {layout === 'grid' ? (
                <>
                  <span className="text-[0.95rem] font-semibold text-ink">{o.label}</span>
                  {o.detail && <span className="text-[0.8rem] leading-snug text-ink-2">{o.detail}</span>}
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

  let screen: ReactNode;
  switch (step.id) {
    case 'who':
      screen = (
        <fieldset className="flex min-w-0 flex-col gap-5">
          <legend className={cn(QUESTION, 'mb-2 p-0')}>Who’s joining?</legend>
          <p className={HINT}>A few quick questions, one at a time. It takes about a minute.</p>
          <div className="grid gap-2.5">
            {WHO.map(({ value, label, detail, Icon }, i) => {
              const chosen = kind === value;
              return (
                <label
                  key={value}
                  onPointerDown={onTap}
                  className={cn(
                    CARD,
                    'relative min-h-[4.5rem] items-center gap-3 px-3.5 py-3',
                    cardState(chosen),
                  )}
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
                      'grid size-11 shrink-0 place-items-center rounded-[10px] transition-colors duration-200',
                      chosen ? 'bg-brand text-on-brand' : 'bg-sunken text-ink-2',
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold text-ink">{label}</span>
                    <span className="text-[0.85rem] leading-snug text-ink-2">{detail}</span>
                  </span>
                  {/* Until the phone is first touched, the first answer pulses: this works. CSS
                      decides (not useReducedMotion, unknown on the server), so the page the server
                      draws is the page the browser keeps; with less motion it isn't seen at all. */}
                  {!touched && i === 0 && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-0 rounded-sm opacity-0 ring-2 ring-spark motion-safe:animate-nudge"
                    />
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      );
      break;
    case 'contact':
      screen = (
        <div className="flex flex-col gap-5">
          {heading(
            'Where should we send your invite?',
            business
              ? 'We’ll email you the day BUKU opens, and get in touch to help you set up.'
              : 'One email the day BUKU opens. Nothing else unless you ask.',
          )}
          {text('email', 'Email', {
            required: true,
            type: 'email',
            inputMode: 'email',
            autoComplete: 'email',
            maxLength: 254,
            placeholder: 'you@example.com',
            first: true,
          })}
          <div className="flex flex-col gap-1.5">
            <label className="flex cursor-pointer items-start gap-3 rounded-sm bg-sunken/70 p-3.5 text-[0.9rem] leading-relaxed text-ink-2">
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
                className="mt-[0.2rem] size-[1.1rem] shrink-0 cursor-pointer accent-[var(--brand)]"
              />
              <span>
                Email me about early access{business ? ', and contact me to help set up my business' : ''}.
                Save my answers as I go, so you can help if I stop halfway. I can ask to be removed at any
                time (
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
        </div>
      );
      break;
    case 'whatsapp':
      screen = text('whatsapp', 'Want help on WhatsApp?', {
        question: true,
        type: 'tel',
        inputMode: 'tel',
        autoComplete: 'tel',
        maxLength: 24,
        placeholder: '+92 300 1234567',
        hint: 'Add your number and we’ll message you to help you set up. Only for that.',
        first: true,
      });
      break;
    case 'business':
      screen = text('businessName', 'What’s your business called?', {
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
      screen = (
        <div className="flex flex-col gap-4">
          {chips(
            'businessType',
            'What kind of business is it?',
            null,
            [...kinds.map((k) => ({ value: k, label: k })), { value: OTHER, label: 'Something else' }],
            'tiles',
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
      screen = chips(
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
      screen = chips(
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
      screen = (
        <div className="flex flex-col gap-5">
          {heading(
            business ? 'Where is it?' : 'Where are you?',
            business
              ? 'BUKU opens city by city. We’ll tell you the day it opens there.'
              : 'We’ll tell you the day BUKU opens near you.',
          )}
          {text('city', 'City', {
            required: true,
            autoComplete: 'address-level2',
            maxLength: 80,
            first: true,
          })}
          <Field label="Country" required error={errors.country}>
            <Select name="country" value={values.country} onChange={(e) => set('country', e.target.value)}>
              {countries.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      );
      break;
    case 'name':
      screen = text('name', business ? 'Who should we ask for?' : 'What should we call you?', {
        question: true,
        required: business,
        autoComplete: 'name',
        maxLength: 120,
        placeholder: 'Your name',
        hint: business
          ? 'So we know who we’re talking to when we help you set up.'
          : 'Only so our email can say hello. You can skip it.',
        first: true,
      });
      break;
  }

  const optional = step.id === 'whatsapp' || (step.id === 'name' && !business);
  // How far screens travel: a full screen in, a little out (as a phone's navigation); none at all
  // when less motion is wanted (they cross-fade instead).
  const into = reduce ? '0%' : '100%';
  const away = reduce ? '0%' : '-30%';

  return (
    <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[minmax(0,1fr)_22.5rem] md:gap-12 lg:gap-20">
      <div className="flex flex-col gap-6 md:sticky md:top-28 md:pt-6">
        {intro}
        <div className="hidden md:block">{points}</div>
        {/* A word that the phone (beside this, or under it on a phone) works. */}
        <p
          aria-hidden
          className={cn(
            'flex items-center gap-2.5 text-[0.95rem] font-medium text-ink transition-opacity duration-500',
            touched && 'opacity-0',
          )}
        >
          <span className="grid size-9 place-items-center rounded-full bg-spark/25 text-ink">
            <Hand className="size-[1.1rem]" />
          </span>
          Try it here: this phone works. Tap an answer to start.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-10">
        <PhoneFrame>
          <form
            noValidate
            onSubmit={onSubmit}
            onPointerDown={() => setTouched(true)}
            onFocus={() => setTouched(true)}
            aria-label="Join the early-access list"
            // Exactly the drawn phone's screen, below its status bar and camera, on every device.
            className="relative flex h-full scroll-mt-20 flex-col overflow-hidden bg-surface pt-12"
          >
            {/* The app's top bar: back, where you are, and whether your answers are saved. */}
            <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3">
              <div className="flex w-24 justify-start">
                {index > 0 && !done ? (
                  <button
                    type="button"
                    onClick={() => go(index - 1, -1)}
                    className="-ml-1 flex h-11 items-center gap-0.5 rounded-full px-1.5 text-[0.95rem] font-medium text-brand-ink transition-opacity active:opacity-60"
                  >
                    <ChevronLeft aria-hidden className="size-5" />
                    Back
                  </button>
                ) : (
                  <LogoMark className="ml-1 size-7" />
                )}
              </div>
              <span aria-hidden className="tabular text-[0.85rem] font-semibold text-ink">
                {done ? 'Early access' : `${String(index + 1)} of ${String(steps.length)}`}
              </span>
              <div className="flex w-24 justify-end pr-1">{!done && <SaveState saving={saving} />}</div>
            </div>
            <div
              role="progressbar"
              aria-label="Your progress"
              aria-valuemin={1}
              aria-valuemax={steps.length}
              aria-valuenow={done ? steps.length : index + 1}
              aria-valuetext={done ? 'Done' : `Step ${String(index + 1)} of ${String(steps.length)}`}
              className="h-[3px] shrink-0 bg-sunken"
            >
              <motion.div
                className="h-full origin-left bg-brand"
                initial={false}
                animate={{ scaleX: done ? 1 : (index + 1) / steps.length }}
                transition={reduce ? { duration: 0 } : { type: 'spring', bounce: 0, duration: 0.45 }}
              />
            </div>
            <p className="sr-only" aria-live="polite">
              {announce && (done ? announce : `${announce} of ${String(steps.length)}`)}
            </p>

            <div ref={stage} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                <motion.div
                  key={done ? 'done' : `${kind}-${step.id}`}
                  data-step={done ? 'done' : step.id}
                  custom={direction}
                  // Like a phone's navigation: forward pushes the next screen in from the right and
                  // the last one slides a little left; back does the reverse.
                  variants={{
                    enter: (dir: 1 | -1) => ({ x: dir === 1 ? into : away, opacity: reduce ? 0 : 1 }),
                    at: { x: '0%', opacity: 1 },
                    leave: (dir: 1 | -1) => ({ x: dir === 1 ? away : into, opacity: reduce ? 0 : 0.6 }),
                  }}
                  initial="enter"
                  animate="at"
                  exit="leave"
                  transition={
                    reduce
                      ? { duration: 0.15, ease: 'easeOut' }
                      : { x: { type: 'spring', bounce: 0, duration: 0.42 }, opacity: { duration: 0.25 } }
                  }
                  // Longer than the phone (the end, with a business's page): it scrolls, and at its
                  // ends the page goes on scrolling, so a swipe on the phone never gets stuck.
                  className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface px-5 pt-6 pb-4"
                >
                  {done ? (
                    <Suspense>
                      <Joined
                        email={done.email}
                        city={values.city}
                        business={business}
                        businessName={values.businessName ?? ''}
                        businessType={values.businessType ?? ''}
                      />
                    </Suspense>
                  ) : (
                    screen
                  )}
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

            {!done && (
              <div className="flex shrink-0 flex-col gap-2.5 border-t border-line bg-surface px-5 pt-3.5 pb-7">
                {/* The bot check (email screen): 8px wider each side than the bar's text, so it gets
                    the 300 px it needs; empty and flat unless it asks for a tick. */}
                {siteKey && step.id === 'contact' && <div ref={box} className="-mx-2 empty:hidden" />}
                {problem && (
                  <p role="alert" className="flex items-start gap-1.5 text-sm font-medium text-danger">
                    <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {problem}
                  </p>
                )}
                <Button type="submit" variant="primary" size="lg" loading={busy} block>
                  {last ? 'Join the early-access list' : 'Continue'}
                </Button>
                {optional && (
                  <Button type="button" variant="ghost" onClick={skip} block>
                    Skip for now
                  </Button>
                )}
              </div>
            )}
          </form>
        </PhoneFrame>
        <div className="md:hidden">{points}</div>
      </div>
    </div>
  );
}

/** "Saved", once answers are being kept: the visitor can see nothing is lost if they stop. */
function SaveState({ saving }: { saving: Saving }) {
  if (saving === 'off') return null;
  return (
    <span
      className={cn(
        'flex items-center gap-1 text-[0.8rem] font-medium',
        saving === 'failed' ? 'text-danger' : 'text-ink-3',
      )}
    >
      {saving === 'saving' && 'Saving…'}
      {saving === 'saved' && (
        <>
          <Check aria-hidden className="size-3.5 text-ok" strokeWidth={3} />
          Saved
        </>
      )}
      {saving === 'failed' && 'Not saved'}
    </span>
  );
}
