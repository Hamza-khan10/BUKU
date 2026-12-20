'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CleanTextInput } from '@/components/ui/clean-text';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/input';
import { KINDS_OF_BUSINESS, isBusinessKind, type BusinessKind } from '@/features/early-access/kinds';
import { PlacePreview, usableName } from './place-preview';

/**
 * "See your place on BUKU" (3.7i): an owner types their business's name and picks what they do,
 * and their page takes shape beside it as they type (the content is the interaction). Nothing is
 * sent anywhere: "Save my spot" opens the early-access form with the name and kind filled in,
 * where the same text rules apply again (and on the server). Before launch only; after, it leads
 * to adding the business.
 */

const NAME_MAX = 80;

export function YourPlace({ early }: { early: boolean }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BusinessKind>('Barbershop');
  const headingId = useId();

  // Only a name the form would take reaches the preview's address and the link.
  const clean = usableName(name);
  const query = new URLSearchParams({ as: 'business', source: 'see-your-place', type: kind });
  if (clean) query.set('name', clean);
  const href = (early ? `/early-access?${query.toString()}` : '/business/new') as Route;

  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-10 rounded-[2rem] bg-sunken/70 p-6 ring-1 ring-line/60 sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] lg:items-center lg:gap-16"
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h2 id={headingId} className="type-section">
            See your place on BUKU
          </h2>
          <p className="max-w-[42ch] text-lg leading-relaxed text-ink-2">
            Type your business’s name and pick what you do. This is how your page could look to the people who
            book.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Field label="Business name" optionalLabel={false}>
            <CleanTextInput
              kind="title"
              value={name}
              maxLength={NAME_MAX}
              autoComplete="organization"
              placeholder="Ali’s Barbershop"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="What you do" optionalLabel={false}>
            <Select value={kind} onChange={(e) => isBusinessKind(e.target.value) && setKind(e.target.value)}>
              {KINDS_OF_BUSINESS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button asChild variant="primary" size="lg">
            <Link href={href}>{early ? 'Save my spot' : 'Add your business'}</Link>
          </Button>
          <p className="text-sm text-ink-2">Starter is free. Nothing to pay before launch.</p>
        </div>
      </div>

      <PlacePreview name={name} kind={kind} />
    </section>
  );
}
