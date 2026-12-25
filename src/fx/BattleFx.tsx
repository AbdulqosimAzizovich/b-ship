import { useEffect, useRef } from 'react';
import { BOARD_SIZE, colOf, rowOf, type CellIndex } from '@/engine';
import { onFx, type BoardSlot, type FxEvent } from './fxBus';

interface Point { x: number; y: number }

interface Particle extends Point {
  kind: 'smoke' | 'spark' | 'drop' | 'fire' | 'ring' | 'flash';
  vx: number;
  vy: number;
  /** Seconds. A negative age delays the particle. */
  age: number;
  life: number;
  size: number;
}

interface Missile {
  from: Point;
  to: Point;
  peak: Point;
  age: number;
  life: number;
}

const GRAVITY = 620;
const spread = (amount: number) => (Math.random() - 0.5) * 2 * amount;

const fieldOf = (slot: BoardSlot) => document.querySelector(`[data-slot="${slot}"]`)?.getBoundingClientRect();

function cellCentre(slot: BoardSlot, cell: CellIndex): (Point & { size: number }) | null {
  const field = fieldOf(slot);
  if (!field) return null;
  const size = field.width / BOARD_SIZE;
  return { x: field.left + (colOf(cell) + 0.5) * size, y: field.top + (rowOf(cell) + 0.5) * size, size };
}

const along = ({ from, peak, to }: Missile, t: number): Point => {
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * peak.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * peak.y + t * t * to.y,
  };
};

function splash(out: Particle[], { x, y, size }: Point & { size: number }): void {
  for (let i = 0; i < 3; i++) {
    out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: -i * 0.13, life: 0.85, size: size * (0.75 + i * 0.35) });
  }
  for (let i = 0; i < 24; i++) {
    out.push({
      kind: 'drop', x: x + spread(size * 0.14), y, vx: spread(size * 2.1), vy: -size * (2.6 + Math.random() * 4.4),
      age: 0, life: 0.55 + Math.random() * 0.3, size: size * (0.03 + Math.random() * 0.05),
    });
  }
}

function blast(out: Particle[], { x, y, size }: Point & { size: number }, delay = 0, power = 1): void {
  out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: -delay, life: 0.24, size: size * 2.3 * power });
  out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: -delay, life: 0.5, size: size * 1.5 * power });
  for (let i = 0; i < 15; i++) {
    out.push({
      kind: 'fire', x: x + spread(size * 0.2), y: y + spread(size * 0.2), vx: spread(size * 1.5), vy: spread(size * 1.2) - size * 0.6,
      age: -delay, life: 0.4 + Math.random() * 0.4, size: size * (0.2 + Math.random() * 0.3) * power,
    });
  }
  for (let i = 0; i < 18; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = size * (3 + Math.random() * 7) * power;
    out.push({
      kind: 'spark', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - size * 2,
      age: -delay, life: 0.35 + Math.random() * 0.45, size: Math.max(1, size * 0.035),
    });
  }
  for (let i = 0; i < 9; i++) {
    out.push({
      kind: 'smoke', x: x + spread(size * 0.25), y, vx: spread(size * 0.35), vy: -size * (0.4 + Math.random() * 0.9),
      age: -delay - 0.08, life: 1 + Math.random() * 0.8, size: size * (0.26 + Math.random() * 0.3) * power,
    });
  }
}

function drawParticle(ctx: CanvasRenderingContext2D, p: Particle): void {
  const t = p.age / p.life;
  const fade = 1 - t;
  switch (p.kind) {
    case 'ring':
      ctx.globalAlpha = fade * 0.85;
      ctx.strokeStyle = '#d9f6ff';
      ctx.lineWidth = Math.max(1, p.size * 0.07 * fade);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - (1 - t) ** 3), 0, Math.PI * 2);
      ctx.stroke();
      return;
    case 'drop':
      ctx.globalAlpha = Math.min(1, fade * 1.8);
      ctx.fillStyle = '#d9f6ff';
      break;
    case 'spark': {
      ctx.globalAlpha = fade;
      ctx.strokeStyle = '#ffd89a';
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.022, p.y - p.vy * 0.022);
      ctx.stroke();
      return;
    }
    case 'smoke':
      ctx.globalAlpha = Math.min(t * 6, 1) * fade * 0.42;
      ctx.fillStyle = '#25323d';
      break;
    case 'fire':
      ctx.globalAlpha = fade * 0.75;
      ctx.fillStyle = t < 0.25 ? '#ffe9b8' : t < 0.55 ? '#ffb04f' : '#e8492f';
      break;
    case 'flash': {
      const radius = p.size * (0.5 + t * 0.5);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
      glow.addColorStop(0, `rgb(255 244 214 / ${fade})`);
      glow.addColorStop(0.4, `rgb(255 170 80 / ${fade * 0.6})`);
      glow.addColorStop(1, 'rgb(255 90 60 / 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
  }
  const radius = p.kind === 'drop' ? p.size : p.size * (p.kind === 'smoke' ? 0.6 + t * 1.6 : 1 - t * 0.5);
  ctx.beginPath();
  ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawMissile(ctx: CanvasRenderingContext2D, missile: Missile): void {
  const t = missile.age / missile.life;
  const now = along(missile, t);
  const next = along(missile, Math.min(1, t + 0.02));
  // Swells towards the viewer at the top of the arc, which reads as altitude.
  const scale = 1 + Math.sin(t * Math.PI) * 1.1;
  ctx.save();
  ctx.translate(now.x, now.y);
  ctx.rotate(Math.atan2(next.y - now.y, next.x - now.x));
  ctx.scale(scale, scale);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#ffb04f';
  ctx.beginPath();
  ctx.moveTo(-9, -2.2);
  ctx.lineTo(-17 - Math.random() * 7, 0);
  ctx.lineTo(-9, 2.2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#e8f1f8';
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(5, -2);
  ctx.lineTo(-7, -2);
  ctx.lineTo(-10, -4.6);
  ctx.lineTo(-9, 0);
  ctx.lineTo(-10, 4.6);
  ctx.lineTo(-7, 2);
  ctx.lineTo(5, 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Full-screen canvas for projectiles and impacts. It holds no React state and only
 * runs a frame loop while something is moving.
 */
export function BattleFx() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let particles: Particle[] = [];
    let missile: Missile | null = null;
    let frame = 0;
    let last = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const step = (time: number) => {
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (missile) {
        missile.age += dt;
        if (missile.age >= missile.life) missile = null;
        else {
          const at = along(missile, missile.age / missile.life);
          for (let i = 0; i < 2; i++) {
            particles.push({
              kind: 'smoke', x: at.x + spread(2), y: at.y + spread(2), vx: spread(9), vy: spread(9),
              age: 0.03, life: 0.5 + Math.random() * 0.35, size: 4 + Math.random() * 4,
            });
          }
        }
      }
      particles = particles.filter((p) => {
        p.age += dt;
        if (p.age < 0) return true;
        if (p.age >= p.life) return false;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'drop' || p.kind === 'spark') p.vy += GRAVITY * dt * (p.kind === 'drop' ? 1 : 0.5);
        drawParticle(ctx, p);
        return true;
      });
      if (missile) drawMissile(ctx, missile);
      frame = missile || particles.length > 0 ? requestAnimationFrame(step) : 0;
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };

    const handle = (event: FxEvent) => {
      const target = cellCentre(event.slot, event.cell);
      if (!target) return;
      if (event.type === 'launch') {
        // Always from the middle of the other board: a real launch position would betray a ship.
        const origin = fieldOf(event.slot === 'target' ? 'home' : 'target');
        const from = origin
          ? { x: origin.left + origin.width / 2, y: origin.top + origin.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight };
        const distance = Math.hypot(target.x - from.x, target.y - from.y);
        missile = {
          from,
          to: target,
          peak: { x: (from.x + target.x) / 2, y: Math.min(from.y, target.y) - distance * 0.32 },
          age: 0,
          life: event.durationMs / 1000,
        };
      } else {
        missile = null;
        if (event.outcome === 'miss') splash(particles, target);
        else blast(particles, target);
        event.wreck.forEach((cell, i) => {
          const centre = cellCentre(event.slot, cell);
          if (centre) blast(particles, centre, 0.22 + i * 0.13, 1.15);
        });
      }
      wake();
    };

    resize();
    window.addEventListener('resize', resize);
    const unsubscribe = onFx(handle);
    return () => {
      unsubscribe();
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-40 size-full" />;
}
