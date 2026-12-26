'use client';

import { BatteryFull, SignalHigh, Wifi } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** The phone's one design width (px): every screen is laid out for it, then scaled (D-154). */
const PHONE_W = 360;
/** Its height, in the same units: as tall as the screen allows, between a short and a tall phone. */
const SHORT = 600;
const TALL = 760;

/**
 * A phone around the early-access app (D-154), on every device, sized as the home page's phone is
 * (D-095): drawn once at one width and scaled to the space it has, so a small phone shows the same
 * app, smaller, never a squashed one. Its height follows the screen too, so the whole phone (and its
 * button) is in view at once and nothing inside needs to hold the page's scroll.
 *
 * The box is sized by CSS from the first paint (nothing moves when the script arrives); the script
 * then scales the drawing to fit it. The drawn parts (body, buttons, status bar, camera, home bar)
 * are decoration, hidden from screen readers; what's inside is the real, working form.
 */
export function PhoneFrame({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const scale = Math.max(0.6, Math.min(1, width / PHONE_W));
      setFit({ scale, height: height / scale });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The box: the phone's width (never wider than its column), and its height in the screen below
  // the site's header (`--phone-gap`), held between a short and a tall phone of that width.
  const size = {
    '--phone-w': `min(100cqw, ${String(PHONE_W)}px)`,
    width: 'var(--phone-w)',
    height: `clamp(calc(var(--phone-w) * ${String(SHORT / PHONE_W)}), calc(100svh - var(--phone-gap)), calc(var(--phone-w) * ${String(TALL / PHONE_W)}))`,
  } as CSSProperties;
  const drawn: CSSProperties = fit
    ? {
        width: PHONE_W,
        height: fit.height,
        transform: `scale(${String(fit.scale)})`,
        transformOrigin: 'top left',
      }
    : { width: '100%', height: '100%' };

  return (
    <div className={cn('@container w-full', className)}>
      <div ref={box} style={size} className="mx-auto [--phone-gap:6rem] md:[--phone-gap:8rem]">
        <div
          style={drawn}
          className={cn(
            'relative rounded-[3.4rem] bg-board p-[0.7rem]',
            'shadow-[0_40px_80px_-24px_rgb(var(--shadow-color)/0.45),0_0_0_1px_rgb(255_255_255/0.14)_inset,0_0_0_1px_rgb(255_255_255/0.1)]',
          )}
        >
          {/* The side buttons: volume on the left, power on the right. */}
          <span aria-hidden className="absolute top-32 -left-[3px] h-14 w-[3px] rounded-l bg-board" />
          <span aria-hidden className="absolute top-48 -left-[3px] h-14 w-[3px] rounded-l bg-board" />
          <span aria-hidden className="absolute top-40 -right-[3px] h-20 w-[3px] rounded-r bg-board" />
          <div className="relative h-full overflow-hidden rounded-[2.75rem] bg-surface">
            {/* The status bar: the time on the left, signal and battery on the right, as on any phone. */}
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 z-30 flex h-12 items-center justify-between px-7 pt-1 text-ink"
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
              className="absolute top-3 left-1/2 z-30 h-[1.85rem] w-[6.6rem] -translate-x-1/2 rounded-full bg-[#050807]"
            />
            {children}
            <span
              aria-hidden
              className="absolute bottom-2 left-1/2 z-30 h-[0.3rem] w-32 -translate-x-1/2 rounded-full bg-ink/75"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
