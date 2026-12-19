"use client";

import React, { useEffect, useRef } from "react";

interface Point {
  x: number;
  y: number;
  z: number;
  isSignal: boolean;
}

/**
 * Cena Vantage (object/steel): pontos medidos em rotação lenta com uma varredura suave.
 * Sem linhas entre pontos, sem glow, pausa fora da tela e respeita prefers-reduced-motion.
 */
export function PointCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const points: Point[] = [];
    const cols = 38;
    const rows = 24;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = (c / (cols - 1)) * 2 - 1;
        const v = (r / (rows - 1)) * 2 - 1;
        const dist = Math.hypot(u * 0.9, v * 1.15);
        if (dist > 1.05) continue;
        // Superfície de um trackpad/estação sutilmente elevada no centro
        const ridge = Math.cos(u * 2.1) * Math.cos(v * 1.8) * 0.24;
        const isSignal = Math.abs(u - 0.18) < 0.08 && Math.abs(v + 0.06) < 0.08;
        points.push({ x: u, y: v, z: ridge, isSignal });
      }
    }

    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    let visible = true;
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    observer.observe(canvas);

    let raf = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const t = reduced ? 1.8 : (now - start) / 1000;
      ctx.clearRect(0, 0, width, height);

      const angle = t * ((Math.PI * 2) / 90);
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const sweepX = ((t % 7) / 7) * 2.4 - 1.2;

      const cx = width * 0.68;
      const cy = height * 0.54;
      const scale = Math.min(width, height) * 0.48;

      for (const p of points) {
        const rx = p.x * cosA - p.z * sinA;
        const rz = p.x * sinA + p.z * cosA;
        const ry = p.y * 0.62 - p.z * 0.45;
        const depth = 1 / (2.4 - rz * 0.55);
        const sx = cx + rx * scale * depth * 1.45;
        const sy = cy + ry * scale * depth * 1.35;

        const sweepBoost = Math.max(0, 1 - Math.abs(rx - sweepX) * 5.2);
        const radius = Math.max(0.8, 1.5 * depth);

        if (p.isSignal) {
          ctx.fillStyle = "rgba(197, 243, 75, 0.85)";
        } else if (sweepBoost > 0.15) {
          ctx.fillStyle = `rgba(232, 238, 245, ${(0.22 + sweepBoost * 0.48).toFixed(2)})`;
        } else {
          const alpha = Math.max(0.08, Math.min(0.32, 0.12 + (rz + 0.5) * 0.14));
          ctx.fillStyle = `rgba(148, 168, 194, ${alpha.toFixed(2)})`;
        }

        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reduced && visible) {
        raf = requestAnimationFrame(draw);
      }
    };

    draw(start);
    if (!reduced) {
      raf = requestAnimationFrame(draw);
    }

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="hero__canvas" aria-hidden="true" />;
}
