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
  { stroke: "#00D4FF", fill: "rgba(0, 212, 255, 0.14)" },
  { stroke: "#A855F7", fill: "rgba(168, 85, 247, 0.14)" },
  { stroke: "#E879F9", fill: "rgba(232, 121, 249, 0.14)" },
  { stroke: "#38BDF8", fill: "rgba(56, 189, 248, 0.14)" },
];

const LIGHT_PALETTE = [
  { stroke: "#7C3AED", fill: "rgba(124, 58, 237, 0.22)" },
  { stroke: "#0EA5E9", fill: "rgba(14, 165, 233, 0.22)" },
  { stroke: "#D946EF", fill: "rgba(217, 70, 239, 0.20)" },
  { stroke: "#6366F1", fill: "rgba(99, 102, 241, 0.22)" },
];

export function InteractiveHeroBg() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let animationId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const pointer = { x: -9999, y: -9999, active: false };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const count = Math.min(26, Math.max(14, Math.floor((width * height) / 55000)));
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

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onLeave, { passive: true });
    window.addEventListener("pointerleave", onLeave, { passive: true });

    // 3D-style Isometric Cube
    const drawIsoCube = (x: number, y: number, r: number, rot: number, stroke: string, fill: string) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot * 0.4);
      const pts: [number, number][] = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }

      // Outer hexagon fill + stroke
      ctx.beginPath();
      pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner 3D cube edges
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.moveTo(0, 0);
      ctx.lineTo(pts[3][0], pts[3][1]);
      ctx.moveTo(0, 0);
      ctx.lineTo(pts[5][0], pts[5][1]);
      ctx.stroke();
      ctx.restore();
    };

    // Dual-Arc Orbital Tech Ring
    const drawOrbital = (x: number, y: number, r: number, rot: number, stroke: string, fill: string) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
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

    // Translucent Glass Orb
    const drawGlassOrb = (x: number, y: number, r: number, stroke: string, fill: string) => {
      const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      grad.addColorStop(0, stroke);
      grad.addColorStop(0.55, fill);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    };

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      const isDark = document.documentElement.classList.contains("dark");
      const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;
      const globalOpacity = isDark ? 0.44 : 0.56;

      // Soft interactive cursor spotlight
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
            const dist = Math.hypot(dx, dy);
            if (dist > 30 && dist < 260) {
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

        // Smooth magnetic lines to pointer
        if (pointer.active) {
          const distP = Math.hypot(pointer.x - n.x, pointer.y - n.y);
          if (distP < 190) {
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
        ctx.shadowColor = c.stroke;
        ctx.shadowBlur = isDark ? 12 : 10;
        if (n.kind === "isoCube") {
          drawIsoCube(n.x, n.y, n.size, n.angle, c.stroke, c.fill);
        } else if (n.kind === "orbital") {
          drawOrbital(n.x, n.y, n.size * 0.95, n.angle, c.stroke, c.fill);
        } else {
          drawGlassOrb(n.x, n.y, n.size * 0.85, c.stroke, c.fill);
        }
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }

      animationId = requestAnimationFrame(render);
    };

    animationId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onLeave);
      window.removeEventListener("pointerleave", onLeave);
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
