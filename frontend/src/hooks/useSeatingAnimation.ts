import { useCallback, useEffect, useRef, useState } from 'react';
import type { Layout, LayoutObject } from '../types';

export type AnimationPhase = 'idle' | 'optimizing' | 'animating' | 'complete';

export interface AnimatedCharacterFrame {
  guestId: string;
  seatId: string;
  x: number;
  y: number;
  pose: 'standing' | 'seated';
  bobY: number;
  stride: number; // -1..1 walk cycle phase
  settleScale: number; // 0.92..1.04 subtle sit-down settle
  opacity: number;
}

interface TravelPlan {
  guestId: string;
  seatId: string;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  delayMs: number;
  travelMs: number;
  settleMs: number;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function getSeatWorldCoords(layout: Layout): Record<string, { x: number; y: number }> {
  const map: Record<string, { x: number; y: number }> = {};
  for (const obj of layout.objects) {
    const rad = ((obj.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    for (const seat of obj.seats) {
      // Rotate seat relative to object origin (Konva rotates around group origin)
      const rx = seat.relX * cos - seat.relY * sin;
      const ry = seat.relX * sin + seat.relY * cos;
      map[seat.seatId] = { x: obj.x + rx, y: obj.y + ry };
    }
  }
  return map;
}

export function getEntranceWorldPoint(
  objects: LayoutObject[],
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  const ent = objects.find((o) => o.type === 'entrance');
  if (ent) {
    return { x: ent.x + ent.width / 2, y: ent.y + ent.height / 2 };
  }
  return { x: canvasWidth / 2, y: canvasHeight - 34 };
}

export function useSeatingAnimation(decorativeAnimationsEnabled: boolean) {
  const [phase, setPhase] = useState<AnimationPhase>('idle');
  const [frames, setFrames] = useState<Record<string, AnimatedCharacterFrame>>({});
  const [completionPulse, setCompletionPulse] = useState(false);
  const rafRef = useRef<number | null>(null);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => stopAnimation, [stopAnimation]);

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const shouldAnimate = decorativeAnimationsEnabled && !prefersReducedMotion;

  const snapToLayout = useCallback(
    (layout: Layout) => {
      stopAnimation();
      const seatCoords = getSeatWorldCoords(layout);
      const next: Record<string, AnimatedCharacterFrame> = {};
      Object.entries(layout.assignments).forEach(([seatId, guestId]) => {
        const pt = seatCoords[seatId];
        if (!pt || !guestId) return;
        next[guestId] = {
          guestId,
          seatId,
          x: pt.x,
          y: pt.y,
          pose: 'seated',
          bobY: 0,
          stride: 0,
          settleScale: 1,
          opacity: 1,
        };
      });
      setFrames(next);
      setPhase('idle');
    },
    [stopAnimation],
  );

  const runTravelPlans = useCallback(
    (plans: TravelPlan[], staticFrames: Record<string, AnimatedCharacterFrame>) => {
      stopAnimation();
      if (!shouldAnimate || plans.length === 0) {
        const done = { ...staticFrames };
        plans.forEach((p) => {
          done[p.guestId] = {
            guestId: p.guestId,
            seatId: p.seatId,
            x: p.endX,
            y: p.endY,
            pose: 'seated',
            bobY: 0,
            stride: 0,
            settleScale: 1,
            opacity: 1,
          };
        });
        setFrames(done);
        setPhase('complete');
        return;
      }

      setPhase('animating');
      setCompletionPulse(false);
      const t0 = performance.now();
      const totalDuration = Math.max(
        ...plans.map((p) => p.delayMs + p.travelMs + p.settleMs),
      );

      const step = (now: number) => {
        const elapsed = now - t0;
        const next: Record<string, AnimatedCharacterFrame> = { ...staticFrames };

        for (const p of plans) {
          if (elapsed < p.delayMs) {
            // Waiting cleanly at entrance/start position in standing pose
            next[p.guestId] = {
              guestId: p.guestId,
              seatId: p.seatId,
              x: p.startX,
              y: p.startY,
              pose: 'standing',
              bobY: 0,
              stride: 0,
              settleScale: 1,
              opacity: 0.92,
            };
          } else if (elapsed < p.delayMs + p.travelMs) {
            const rawT = (elapsed - p.delayMs) / p.travelMs;
            const u = easeInOutCubic(Math.min(1, Math.max(0, rawT)));
            const inv = 1 - u;
            // Quadratic Bezier path for natural curved walkway approach
            const x = inv * inv * p.startX + 2 * inv * u * p.ctrlX + u * u * p.endX;
            const y = inv * inv * p.startY + 2 * inv * u * p.ctrlY + u * u * p.endY;
            const walkPhase = rawT * Math.PI * 8;
            next[p.guestId] = {
              guestId: p.guestId,
              seatId: p.seatId,
              x,
              y,
              pose: 'standing',
              bobY: -Math.abs(Math.sin(walkPhase)) * 2.4,
              stride: Math.sin(walkPhase),
              settleScale: 1,
              opacity: 1,
            };
          } else if (elapsed < p.delayMs + p.travelMs + p.settleMs) {
            const sT = (elapsed - p.delayMs - p.travelMs) / p.settleMs;
            // Subtle settling dip into seated pose
            const settleDip = Math.sin(sT * Math.PI) * 2.2;
            const settleScale = 1 + Math.sin(sT * Math.PI) * 0.05;
            next[p.guestId] = {
              guestId: p.guestId,
              seatId: p.seatId,
              x: p.endX,
              y: p.endY,
              pose: 'seated',
              bobY: settleDip,
              stride: 0,
              settleScale,
              opacity: 1,
            };
          } else {
            next[p.guestId] = {
              guestId: p.guestId,
              seatId: p.seatId,
              x: p.endX,
              y: p.endY,
              pose: 'seated',
              bobY: 0,
              stride: 0,
              settleScale: 1,
              opacity: 1,
            };
          }
        }

        setFrames(next);
        if (elapsed < totalDuration) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          setPhase('complete');
          setCompletionPulse(true);
          setTimeout(() => setCompletionPulse(false), 1200);
        }
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [shouldAnimate, stopAnimation],
  );

  /**
   * Animate an entire optimized layout deterministically from entrance (or old seat)
   * to assigned seats using staggered batch timing so large guest lists stay smooth.
   */
  const animateOptimization = useCallback(
    (previousLayout: Layout | null, nextLayout: Layout) => {
      const nextSeats = getSeatWorldCoords(nextLayout);
      const prevSeats = previousLayout ? getSeatWorldCoords(previousLayout) : {};
      const prevByGuest: Record<string, string> = {};
      if (previousLayout) {
        Object.entries(previousLayout.assignments).forEach(([sid, gid]) => {
          if (gid) prevByGuest[gid] = sid;
        });
      }

      const entrance = getEntranceWorldPoint(
        nextLayout.objects,
        nextLayout.canvasWidth,
        nextLayout.canvasHeight,
      );

      const entries = Object.entries(nextLayout.assignments)
        .filter(([sid, gid]) => Boolean(gid) && Boolean(nextSeats[sid]))
        // Deterministic ordering by seatId / target distance so waves look organized
        .sort((a, b) => a[0].localeCompare(b[0]));

      // Cap total stagger window to <= 2000ms even for 150+ guests
      const stepDelay = entries.length > 1 ? Math.min(75, Math.floor(1900 / entries.length)) : 0;

      const plans: TravelPlan[] = [];
      const staticFrames: Record<string, AnimatedCharacterFrame> = {};

      entries.forEach(([seatId, guestId], idx) => {
        const end = nextSeats[seatId];
        const prevSid = prevByGuest[guestId];
        const prevPt = prevSid ? prevSeats[prevSid] : null;

        // If already sitting on the exact same seat, keep settled
        if (prevPt && Math.hypot(prevPt.x - end.x, prevPt.y - end.y) < 2) {
          staticFrames[guestId] = {
            guestId,
            seatId,
            x: end.x,
            y: end.y,
            pose: 'seated',
            bobY: 0,
            stride: 0,
            settleScale: 1,
            opacity: 1,
          };
          return;
        }

        const startX = prevPt ? prevPt.x : entrance.x + ((idx % 5) - 2) * 10;
        const startY = prevPt ? prevPt.y : entrance.y;
        const dist = Math.hypot(end.x - startX, end.y - startY);
        const travelMs = Math.max(680, Math.min(1350, Math.round(520 + dist * 1.15)));
        const midX = (startX + end.x) / 2;
        const midY = (startY + end.y) / 2;
        const curveSign = idx % 2 === 0 ? 1 : -1;

        plans.push({
          guestId,
          seatId,
          startX,
          startY,
          ctrlX: midX + curveSign * Math.min(36, dist * 0.12),
          ctrlY: midY - 18,
          endX: end.x,
          endY: end.y,
          delayMs: prevPt ? 0 : idx * stepDelay,
          travelMs,
          settleMs: 260,
        });
      });

      runTravelPlans(plans, staticFrames);
    },
    [runTravelPlans],
  );

  /**
   * Animate a single guest moving from their previous seat (or entrance) to a target seat.
   */
  const animateSingleMove = useCallback(
    (layoutBefore: Layout, layoutAfter: Layout, guestId: string, targetSeatId: string) => {
      const seatsAfter = getSeatWorldCoords(layoutAfter);
      const seatsBefore = getSeatWorldCoords(layoutBefore);
      const end = seatsAfter[targetSeatId];
      if (!end) {
        snapToLayout(layoutAfter);
        return;
      }

      let start = getEntranceWorldPoint(
        layoutAfter.objects,
        layoutAfter.canvasWidth,
        layoutAfter.canvasHeight,
      );
      const prevEntry = Object.entries(layoutBefore.assignments).find(
        ([, gid]) => gid === guestId,
      );
      if (prevEntry && seatsBefore[prevEntry[0]]) {
        start = seatsBefore[prevEntry[0]];
      }

      const staticFrames: Record<string, AnimatedCharacterFrame> = {};
      Object.entries(layoutAfter.assignments).forEach(([sid, gid]) => {
        if (!gid || gid === guestId) return;
        const pt = seatsAfter[sid];
        if (pt) {
          staticFrames[gid] = {
            guestId: gid,
            seatId: sid,
            x: pt.x,
            y: pt.y,
            pose: 'seated',
            bobY: 0,
            stride: 0,
            settleScale: 1,
            opacity: 1,
          };
        }
      });

      const dist = Math.hypot(end.x - start.x, end.y - start.y);
      runTravelPlans(
        [
          {
            guestId,
            seatId: targetSeatId,
            startX: start.x,
            startY: start.y,
            ctrlX: (start.x + end.x) / 2,
            ctrlY: (start.y + end.y) / 2 - 22,
            endX: end.x,
            endY: end.y,
            delayMs: 0,
            travelMs: Math.max(520, Math.min(950, Math.round(420 + dist * 0.9))),
            settleMs: 240,
          },
        ],
        staticFrames,
      );
    },
    [runTravelPlans, snapToLayout],
  );

  return {
    phase,
    setPhase,
    frames,
    completionPulse,
    snapToLayout,
    animateOptimization,
    animateSingleMove,
    stopAnimation,
  };
}
