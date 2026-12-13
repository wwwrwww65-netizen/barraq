"use client";

import { useEffect, useRef } from "react";

interface ShapeNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  kind: "isoCube" | "orbital" | "glassOrb";
  colorIdx: number;
  angle: number;
  vAngle: number;
}

const DARK_PALETTE = [
  { stroke: "#00D4FF", fill: "rgba(0, 212, 255, 0.14)", glow: "rgba(0, 212, 255, 0.22)" },
  { stroke: "#A855F7", fill: "rgba(168, 85, 247, 0.14)", glow: "rgba(168, 85, 247, 0.22)" },
  { stroke: "#E879F9", fill: "rgba(232, 121, 249, 0.14)", glow: "rgba(232, 121, 249, 0.22)" },
  { stroke: "#38BDF8", fill: "rgba(56, 189, 248, 0.14)", glow: "rgba(56, 189, 248, 0.22)" },
];

const LIGHT_PALETTE = [
  { stroke: "#7C3AED", fill: "rgba(124, 58, 237, 0.22)", glow: "rgba(124, 58, 237, 0.18)" },
  { stroke: "#0EA5E9", fill: "rgba(14, 165, 233, 0.22)", glow: "rgba(14, 165, 233, 0.18)" },
  { stroke: "#D946EF", fill: "rgba(217, 70, 239, 0.20)", glow: "rgba(217, 70, 239, 0.16)" },
  { stroke: "#6366F1", fill: "rgba(99, 102, 241, 0.22)", glow: "rgba(99, 102, 241, 0.18)" },
];

// Precomputed unit hexagon vertices to eliminate trig inside per-frame loop
const UNIT_HEX: [number, number][] = Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 3) * i - Math.PI / 6;
  return [Math.cos(a), Math.sin(a)];
});

export function InteractiveHeroBg() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cleanup: (() => void) | undefined;

    const startCanvas = () => {
      const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
      if (!ctx) return;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let animationId = 0;
      let running = true;
      let width = window.innerWidth;
      let height = window.innerHeight;
      let isDark = document.documentElement.classList.contains("dark");

      const pointer = { x: -9999, y: -9999, active: false };

      const resize = () => {
        width = window.innerWidth;
        height = window.innerHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      resize();

      // Observe theme class changes instead of reading DOM classList 60 times/sec
      const themeObserver = new MutationObserver(() => {
        isDark = document.documentElement.classList.contains("dark");
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });

      const count = Math.min(22, Math.max(12, Math.floor((width * height) / 65000)));
      const kinds: ShapeNode["kind"][] = ["isoCube", "orbital", "glassOrb"];
      const nodes: ShapeNode[] = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        size: 16 + Math.random() * 16,
        kind: kinds[i % kinds.length],
        colorIdx: i % 4,
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 0.01,
      }));

      const onPointerMove = (e: PointerEvent) => {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
      };
      const onTouchMove = (e: TouchEvent) => {
        if (e.touches[0]) {
          pointer.x = e.touches[0].clientX;
          pointer.y = e.touches[0].clientY;
          pointer.active = true;
        }
      };
      const onLeave = () => {
        pointer.active = false;
      };

      let resizeTimer = 0;
      const onResize = () => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(resize, 100);
      };

      const drawIsoCube = (x: number, y: number, r: number, rot: number, stroke: string, fill: string, glow: string) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot * 0.4);

        // Soft halo pass (replaces expensive per-shape ctx.shadowBlur)
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();

        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const px = UNIT_HEX[i][0] * r;
          const py = UNIT_HEX[i][1] * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(UNIT_HEX[1][0] * r, UNIT_HEX[1][1] * r);
        ctx.moveTo(0, 0);
        ctx.lineTo(UNIT_HEX[3][0] * r, UNIT_HEX[3][1] * r);
        ctx.moveTo(0, 0);
        ctx.lineTo(UNIT_HEX[5][0] * r, UNIT_HEX[5][1] * r);
        ctx.stroke();
        ctx.restore();
      };

      const drawOrbital = (x: number, y: number, r: number, rot: number, stroke: string, fill: string, glow: string) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);

        ctx.beginPath();
        ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();

        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.8;

        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 1.35);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, r * 0.62, Math.PI * 0.5, Math.PI * 1.75);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };

      const drawGlassOrb = (x: number, y: number, r: number, stroke: string, fill: string) => {
        const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 1.15);
        grad.addColorStop(0, stroke);
        grad.addColorStop(0.55, fill);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.beginPath();
        ctx.arc(x, y, r * 1.15, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      };

      const render = () => {
        if (!running) return;
        ctx.clearRect(0, 0, width, height);
        const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;
        const globalOpacity = isDark ? 0.44 : 0.56;

        if (pointer.active) {
          const aura = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 180);
          aura.addColorStop(0, isDark ? "rgba(0, 212, 255, 0.16)" : "rgba(109, 40, 217, 0.14)");
          aura.addColorStop(0.5, isDark ? "rgba(217, 70, 239, 0.08)" : "rgba(2, 132, 199, 0.08)");
          aura.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(pointer.x, pointer.y, 180, 0, Math.PI * 2);
          ctx.fill();
        }

        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];

          if (!reducedMotion) {
            if (pointer.active) {
              const dx = pointer.x - n.x;
              const dy = pointer.y - n.y;
              const distSq = dx * dx + dy * dy;
              if (distSq > 900 && distSq < 67600) {
                const dist = Math.sqrt(distSq);
                const force = (1 - dist / 260) * 0.065;
                n.vx += (dx / dist) * force;
                n.vy += (dy / dist) * force;
              }
            }

            n.vx *= 0.985;
            n.vy *= 0.985;
            n.x += n.vx;
            n.y += n.vy;
            n.angle += n.vAngle;

            if (n.x < -40) n.x = width + 40;
            if (n.x > width + 40) n.x = -40;
            if (n.y < -40) n.y = height + 40;
            if (n.y > height + 40) n.y = -40;
          }

          if (pointer.active) {
            const dx = pointer.x - n.x;
            const dy = pointer.y - n.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 36100) {
              const distP = Math.sqrt(distSq);
              ctx.strokeStyle = isDark
                ? `rgba(0, 212, 255, ${(1 - distP / 190) * 0.38})`
                : `rgba(91, 33, 182, ${(1 - distP / 190) * 0.35})`;
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.moveTo(n.x, n.y);
              ctx.lineTo(pointer.x, pointer.y);
              ctx.stroke();
            }
          }

          const c = palette[n.colorIdx];
          ctx.globalAlpha = globalOpacity;
          if (n.kind === "isoCube") {
            drawIsoCube(n.x, n.y, n.size, n.angle, c.stroke, c.fill, c.glow);
          } else if (n.kind === "orbital") {
            drawOrbital(n.x, n.y, n.size * 0.95, n.angle, c.stroke, c.fill, c.glow);
          } else {
            drawGlassOrb(n.x, n.y, n.size * 0.85, c.stroke, c.fill);
          }
          ctx.globalAlpha = 1;
        }

        if (!reducedMotion) {
          animationId = requestAnimationFrame(render);
        }
      };

      const onVisibilityChange = () => {
        if (document.hidden) {
          running = false;
          cancelAnimationFrame(animationId);
        } else if (!running) {
          running = true;
          animationId = requestAnimationFrame(render);
        }
      };

      window.addEventListener("resize", onResize, { passive: true });
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("touchmove", onTouchMove, { passive: true });
      window.addEventListener("touchend", onLeave, { passive: true });
      window.addEventListener("pointerleave", onLeave, { passive: true });
      document.addEventListener("visibilitychange", onVisibilityChange);

      animationId = requestAnimationFrame(render);

      cleanup = () => {
        running = false;
        cancelAnimationFrame(animationId);
        window.clearTimeout(resizeTimer);
        themeObserver.disconnect();
        window.removeEventListener("resize", onResize);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("touchmove", onTouchMove);
        window.removeEventListener("touchend", onLeave);
        window.removeEventListener("pointerleave", onLeave);
        document.removeEventListener("visibilitychange", onVisibilityChange);
      };
    };

    // Defer canvas startup until browser idle so First Contentful Paint & Hydration are instant
    const idleApi = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId = 0;
    let timerId = 0;
    if (typeof idleApi.requestIdleCallback === "function") {
      idleId = idleApi.requestIdleCallback(startCanvas, { timeout: 300 });
    } else {
      timerId = window.setTimeout(startCanvas, 60);
    }

    return () => {
      if (idleId && typeof idleApi.cancelIdleCallback === "function") {
        idleApi.cancelIdleCallback(idleId);
      }
      if (timerId) window.clearTimeout(timerId);
      cleanup?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 h-full w-full"
    />
  );
}
