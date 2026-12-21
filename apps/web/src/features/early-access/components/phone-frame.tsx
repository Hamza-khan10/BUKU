import { BatteryFull, SignalHigh, Wifi } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * A phone around the early-access app (D-154), from tablet width up: a dark body, the screen, the
 * status bar, the camera island and the home bar, so it reads as a device you can use. It's as tall
 * as the window allows (up to a real phone's shape), so the whole phone is in view on a laptop. On a phone the app is the
 * screen itself, so none of this is drawn: no phone inside a phone. The drawn parts are decoration,
 * hidden from screen readers; what's inside is the real, working form.
 */
export function PhoneFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'md:relative md:mx-auto md:w-[23.5rem] md:shrink-0 md:rounded-[3.4rem] md:bg-board md:p-[0.7rem]',
        'md:shadow-[0_40px_80px_-24px_rgb(var(--shadow-color)/0.45),0_0_0_1px_rgb(255_255_255/0.14)_inset,0_0_0_1px_rgb(255_255_255/0.1)]',
        className,
      )}
    >
      {/* The side buttons: volume on the left, power on the right. */}
      <span
        aria-hidden
        className="absolute top-32 -left-[3px] hidden h-14 w-[3px] rounded-l bg-board md:block"
      />
      <span
        aria-hidden
        className="absolute top-48 -left-[3px] hidden h-14 w-[3px] rounded-l bg-board md:block"
      />
      <span
        aria-hidden
        className="absolute top-40 -right-[3px] hidden h-20 w-[3px] rounded-r bg-board md:block"
      />
      <div className="md:relative md:h-[clamp(34rem,calc(100dvh-10rem),46rem)] md:overflow-hidden md:rounded-[2.75rem] md:bg-surface">
        {/* The status bar: the time on the left, signal and battery on the right, as on any phone. */}
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 z-30 hidden h-12 items-center justify-between px-7 pt-1 text-ink md:flex"
        >
          <span className="tabular text-[0.9rem] font-semibold tracking-[-0.01em]">9:41</span>
          <span className="flex items-center gap-1">
            <SignalHigh className="size-4" strokeWidth={2.5} />
            <Wifi className="size-4" strokeWidth={2.5} />
            <BatteryFull className="size-[1.35rem]" strokeWidth={1.75} />
          </span>
        </div>
        <span
          aria-hidden
          className="absolute top-3 left-1/2 z-30 hidden h-[1.85rem] w-[6.6rem] -translate-x-1/2 rounded-full bg-[#050807] md:block"
        />
        {children}
        <span
          aria-hidden
          className="absolute bottom-2 left-1/2 z-30 hidden h-[0.3rem] w-32 -translate-x-1/2 rounded-full bg-ink/75 md:block"
        />
      </div>
    </div>
  );
}
