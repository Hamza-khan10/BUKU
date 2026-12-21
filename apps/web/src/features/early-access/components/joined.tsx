'use client';

import { Check } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { PlacePreview } from '@/features/marketing/components/place-preview';
import { cn } from '@/lib/cn';
import { HINT, QUESTION } from './screen-type';

/**
 * The early-access app's last screen (D-154): on the list, and, for a business, its page as it'll
 * be. Loaded only when someone reaches the last question (most visitors never need it), so the page
 * itself stays light. The news takes the focus: the button that had it is gone.
 */
export default function Joined({
  email,
  city,
  business,
  businessName,
  businessType,
}: {
  email: string;
  city: string | undefined;
  business: boolean;
  businessName: string;
  businessType: string;
}) {
  const reduce = useReducedMotion();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div className="flex flex-col items-start gap-4">
      <motion.span
        aria-hidden
        className="grid size-14 place-items-center rounded-full bg-ok-soft text-ok"
        initial={reduce ? false : { scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', bounce: 0.35, duration: 0.5 }}
      >
        <Check className="size-7" strokeWidth={2.5} />
      </motion.span>
      <h2 ref={heading} tabIndex={-1} className={cn(QUESTION, 'outline-none')}>
        You’re on the list
      </h2>
      <p className={HINT}>
        We’ll email <span className="font-semibold [overflow-wrap:anywhere] text-ink">{email}</span> when BUKU
        opens{city?.trim() ? ` in ${city.trim()}` : ''}.
        {business && ' We’ll also get in touch to help you set up.'}
      </p>
      {business && (
        <div className="flex w-full flex-col gap-2 pt-2">
          <p className="text-[0.85rem] font-semibold text-ink-2">Your place on BUKU</p>
          <PlacePreview bare name={businessName} kind={businessType} city={city} />
        </div>
      )}
    </div>
  );
}
