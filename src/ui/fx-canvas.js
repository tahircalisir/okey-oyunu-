/**
 * Lightweight Canvas 2D FX overlay (confetti, golden sparkles, penalty ring).
 * Runs requestAnimationFrame ONLY while particles/flashes are active (0% idle CPU).
 */

function prefersReducedMotion() {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

export function createFxCanvas(canvasEl) {
  const particles = [];
  const rings = [];
  let rafId = null;
  let ctx = null;
  let width = 0;
  let height = 0;

  function resize() {
    if (!canvasEl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth || 800;
    height = window.innerHeight || 450;
    canvasEl.width = Math.floor(width * dpr);
    canvasEl.height = Math.floor(height * dpr);
    ctx = canvasEl.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  if (canvasEl) {
    resize();
    window.addEventListener('resize', resize, { passive: true });
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
    }
  }

  function tick() {
    if (!ctx) {
      rafId = null;
      return;
    }
    ctx.clearRect(0, 0, width, height);

    // Update & draw particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= p.drag;
      p.rot += p.vrot;
      p.life -= p.decay;

      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
      }
      ctx.restore();
    }

    // Update & draw expanding rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.radius += r.speed;
      r.life -= r.decay;
      if (r.life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, r.life);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (particles.length > 0 || rings.length > 0) {
      rafId = requestAnimationFrame(tick);
    } else {
      stopLoop();
    }
  }

  function ensureRunning() {
    if (rafId === null && canvasEl && !prefersReducedMotion()) {
      if (!ctx) resize();
      rafId = requestAnimationFrame(tick);
    }
  }

  function celebrateWin() {
    if (!canvasEl || prefersReducedMotion()) return;
    if (!width) resize();
    const palette = ['#f5c451', '#ff595e', '#38bdf8', '#4ade80', '#ffffff', '#facc15'];
    for (let i = 0; i < 65; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
      const speed = 5 + Math.random() * 8;
      particles.push({
        x: width * (0.2 + Math.random() * 0.6),
        y: height * 0.45,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2,
        gravity: 0.22,
        drag: 0.99,
        size: 6 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.22,
        color: palette[i % palette.length],
        shape: i % 3 === 0 ? 'circle' : 'rect',
        life: 1.0,
        decay: 0.012 + Math.random() * 0.008,
      });
    }
    ensureRunning();
  }

  function sparkleAt(x, y, color = '#f5c451') {
    if (!canvasEl || prefersReducedMotion()) return;
    if (!width) resize();
    const cx = typeof x === 'number' ? x : width * 0.5;
    const cy = typeof y === 'number' ? y : height * 0.5;

    rings.push({
      x: cx,
      y: cy,
      radius: 8,
      speed: 3.4,
      lineWidth: 2.5,
      color,
      life: 0.9,
      decay: 0.04,
    });

    for (let i = 0; i < 18; i++) {
      const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.25;
      const speed = 2 + Math.random() * 4;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0.05,
        drag: 0.95,
        size: 4 + Math.random() * 4,
        rot: 0,
        vrot: 0.12,
        color: i % 2 === 0 ? color : '#fff8d6',
        shape: 'circle',
        life: 1.0,
        decay: 0.032 + Math.random() * 0.015,
      });
    }
    ensureRunning();
  }

  function penaltyFlash() {
    if (!canvasEl || prefersReducedMotion()) return;
    if (!width) resize();
    rings.push({
      x: width * 0.5,
      y: height * 0.8,
      radius: 16,
      speed: 6.5,
      lineWidth: 4,
      color: '#ef4444',
      life: 0.85,
      decay: 0.045,
    });
    ensureRunning();
  }

  function clear() {
    particles.length = 0;
    rings.length = 0;
    stopLoop();
  }

  function isActive() {
    return rafId !== null;
  }

  return { celebrateWin, sparkleAt, penaltyFlash, clear, isActive };
}
