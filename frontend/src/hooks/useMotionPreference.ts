import { useEffect, useState } from 'react';

const MOTION_KEY = 'vivahsthan_decorative_motion';

export function useMotionPreference() {
  const [decorativeEnabled, setDecorativeEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(MOTION_KEY);
      if (saved !== null) return saved === 'true';
    } catch {
      // ignore
    }
    return true;
  });

  const [osReduced, setOsReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setOsReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const toggleDecorative = () => {
    setDecorativeEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MOTION_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  return {
    decorativeEnabled,
    osReduced,
    animationsActive: decorativeEnabled && !osReduced,
    toggleDecorative,
  };
}
