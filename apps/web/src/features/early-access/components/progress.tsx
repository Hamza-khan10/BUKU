'use client';

import { motion, useReducedMotion } from 'motion/react';

/**
 * How far along the early-access steps someone is: a thin emerald line that fills, with the Saffron
 * spark (the "you are here" of BUKU's queues) at its leading edge, and the step in words. The words
 * are what screen readers get; the line only shows them.
 */
export function StepProgress({ step, of }: { step: number; of: number }) {
  const reduce = useReducedMotion();
  // The first step already counts: the line is never empty, so starting feels like progress.
  const filled = (step / of) * 100;
  const move = reduce ? { duration: 0 } : ({ type: 'spring', bounce: 0, duration: 0.45 } as const);
  return (
    <div className="flex items-center gap-4">
      <div
        role="progressbar"
        aria-label="Your progress"
        aria-valuemin={1}
        aria-valuemax={of}
        aria-valuenow={step}
        aria-valuetext={`Step ${String(step)} of ${String(of)}`}
        className="relative h-1.5 flex-1 rounded-full bg-sunken"
      >
        {/* The fill and the spark move as one, by transform only: a full-width layer slid left. */}
        <div className="absolute inset-0 overflow-hidden rounded-full">
          <motion.div
            className="h-full w-full rounded-full bg-brand"
            initial={false}
            animate={{ x: `${String(filled - 100)}%` }}
            transition={move}
          />
        </div>
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          initial={false}
          animate={{ x: `${String(filled - 100)}%` }}
          transition={move}
        >
          <span className="absolute top-1/2 -right-1.5 size-3 -translate-y-1/2 rounded-full bg-spark ring-[3px] ring-surface" />
        </motion.div>
      </div>
      <span className="tabular shrink-0 text-sm font-medium text-ink-2" aria-hidden>
        {step} of {of}
      </span>
    </div>
  );
}
