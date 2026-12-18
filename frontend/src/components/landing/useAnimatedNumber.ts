import { useEffect, useRef, useState } from 'react';

/**
 * Плавная интерполяция чисел на requestAnimationFrame для живой сметы.
 * Уважает prefers-reduced-motion и гарантированно отменяет rAF на unmount.
 */
export function useAnimatedNumber(target: number, durationMs = 320): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const from = currentRef.current;
    if (!Number.isFinite(target) || Math.abs(target - from) < 0.005 || durationMs <= 0) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTs = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const t = Math.min(1, elapsed / durationMs);
      // Cubic ease-out — быстрый отклик, мягкая доводка
      const eased = 1 - (1 - t) ** 3;
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplay(next);

      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [target, durationMs]);

  return display;
}
