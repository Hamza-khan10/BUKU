import { normalizeText, textProblem } from '@buku/validation';
import { initials } from '@/components/ui/avatar';
import { cn } from '@/lib/cn';
import { EXAMPLE_SERVICES, isBusinessKind } from '@/features/early-access/kinds';

const NAME_MAX = 80;

/** A shop's name as an address ("Ali's Barbershop" → ali-s-barbershop), as BUKU makes them. */
export const placeSlug = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'your-business';

/** A name the form would take (2 to 80 characters, BUKU's title rules), cleaned; else null. */
export function usableName(name: string): string | null {
  const clean = normalizeText(name, 'title');
  return clean.length >= 2 && clean.length <= NAME_MAX && !textProblem(clean, 'title') ? clean : null;
}

/**
 * A small version of a business's page on BUKU (3.7i), drawn from what the owner has typed: their
 * name, what they do, and where. An illustration, so it's hidden from screen readers and captioned
 * as an example; the services are examples for that kind of business, shown only for the kinds BUKU
 * has examples for (never invented for one it doesn't know).
 */
export function PlacePreview({
  name,
  kind,
  city,
  bare = false,
  className,
}: {
  name: string;
  kind: string;
  city?: string | undefined;
  /** The page alone, without the phone around it (inside the early-access app, D-154). */
  bare?: boolean;
  className?: string;
}) {
  const clean = usableName(name);
  const place = city ? normalizeText(city, 'title') : '';
  const services = isBusinessKind(kind) ? EXAMPLE_SERVICES[kind] : null;
  const page = (
    <div
      className={cn(
        'flex flex-col gap-4 text-ink',
        bare ? 'rounded-2xl bg-surface p-4 ring-1 ring-line' : 'scope-light rounded-[1.75rem] bg-canvas p-5',
      )}
    >
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brand-soft text-base font-semibold text-brand-ink">
          {clean ? initials(clean) : 'B'}
        </span>
        <span className="flex min-w-0 flex-col">
          <span
            className={cn('truncate text-[1.05rem] font-semibold tracking-[-0.01em]', !clean && 'text-ink-3')}
          >
            {clean ?? 'Your business'}
          </span>
          <span className="truncate text-sm text-ink-2">
            {kind || 'What you do'}
            {place && ` in ${place}`}
          </span>
        </span>
      </div>
      <div className="flex flex-wrap gap-2 text-[0.8rem] font-medium">
        <span className="rounded-full bg-ok-soft px-2.5 py-1 text-brand-ink">Open now</span>
        <span className="rounded-full bg-sunken px-2.5 py-1 text-ink-2">3 in the queue</span>
      </div>
      {services && (
        <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4 text-[0.92rem] ring-1 ring-line">
          {services.map(([service, length]) => (
            <li key={service} className="flex items-center justify-between gap-3 py-2.5">
              <span className="truncate">{service}</span>
              <span className="tabular shrink-0 text-ink-3">{length}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2 text-[0.9rem] font-semibold">
        <span className="grid h-10 place-items-center rounded-full bg-brand text-on-brand">Book a time</span>
        <span className="grid h-10 place-items-center rounded-full bg-surface ring-1 ring-line">
          Join the queue
        </span>
      </div>
      <span className="truncate text-center text-[0.8rem] text-ink-3">
        onbuku.com/b/{placeSlug(clean ?? '')}
      </span>
    </div>
  );
  if (bare)
    return (
      <div aria-hidden className={className}>
        {page}
      </div>
    );
  return (
    <figure className={cn('flex flex-col items-center gap-3', className)}>
      <div aria-hidden className="w-full max-w-[21rem] rounded-[2.25rem] bg-board p-2.5 shadow-lift">
        {page}
      </div>
      <figcaption className="text-sm text-ink-3">An example of your page on BUKU</figcaption>
    </figure>
  );
}
