import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface HoverScrollRowProps {
  children: React.ReactNode;
  className?: string;
  scrollStep?: number;
  arrowTopClass?: string;
}

/**
 * Horizontal scroll row whose left/right arrow buttons:
 * 1. NEVER appear if the row items fit within the container without overflowing.
 * 2. Remain completely hidden until the user moves the cursor onto that specific row.
 * 3. Only show the left arrow when scrolled right, and right arrow when more items remain on the right.
 */
export const HoverScrollRow: React.FC<HoverScrollRowProps> = ({
  children,
  className = 'no-scrollbar flex gap-5 overflow-x-auto pb-2 snap-x',
  scrollStep = 470,
  arrowTopClass = 'top-[38%]',
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 6) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 6);
    setCanScrollRight(el.scrollLeft < maxScroll - 6);
  }, []);

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    updateScrollState();

    const t = window.setTimeout(updateScrollState, 150);
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScrollState);
      ro.observe(el);
    }

    return () => {
      window.clearTimeout(t);
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      ro?.disconnect();
    };
  }, [updateScrollState, children]);

  const scrollByDir = (dir: 'left' | 'right') => {
    rowRef.current?.scrollBy({
      left: dir === 'left' ? -scrollStep : scrollStep,
      behavior: 'smooth',
    });
  };

  return (
    <div className="relative group/scrollrow">
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByDir('left')}
          aria-label="Scroll left"
          className={`hidden sm:flex absolute -left-3 ${arrowTopClass} -translate-y-1/2 z-20 h-10 w-10 items-center justify-center rounded-full shadow-xl border border-slate-200/80 opacity-0 pointer-events-none group-hover/scrollrow:opacity-100 group-hover/scrollrow:pointer-events-auto hover:scale-105 transition-all duration-200 cursor-pointer`}
          style={{ backgroundColor: '#FFFFFF', color: '#0F172A' }}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}

      <div ref={rowRef} className={className}>
        {children}
      </div>

      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByDir('right')}
          aria-label="Scroll right"
          className={`hidden sm:flex absolute -right-3 ${arrowTopClass} -translate-y-1/2 z-20 h-10 w-10 items-center justify-center rounded-full shadow-xl border border-slate-200/80 opacity-0 pointer-events-none group-hover/scrollrow:opacity-100 group-hover/scrollrow:pointer-events-auto hover:scale-105 transition-all duration-200 cursor-pointer`}
          style={{ backgroundColor: '#FFFFFF', color: '#0F172A' }}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      )}
    </div>
  );
};
