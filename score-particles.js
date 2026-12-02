(function (root) {
  'use strict';

  const palette = [
    ['#b92c5b', '#f56b7c', '#ffe4d7'],
    ['#387e50', '#83bf63', '#edf9b9'],
    ['#2685b1', '#57cade', '#e1fbff'],
    ['#a84687', '#e77bb5', '#ffe6f6'],
    ['#b9782b', '#f5ba52', '#fff2b2'],
    ['#5745a0', '#8776d2', '#eee9ff'],
  ];
  const motion = root.matchMedia('(prefers-reduced-motion: reduce)');
  let active = null;
  let serial = 0;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function randomSequence() {
    let state = Math.imul(++serial, 0x9e3779b9);
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function visible(rect, { width, height }) {
    return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < width && rect.top < height;
  }

  // Each palette column holds a drop, a sparkle and a tapered streak. Rasterize once.
  const stampSize = 48;
  let atlas;
  let surface;

  function makeAtlas() {
    const image = document.createElement('canvas');
    image.width = palette.length * stampSize;
    image.height = 3 * stampSize;
    const brush = image.getContext('2d');
    if (!brush) return null;

    palette.forEach(([edge, fill, highlight], column) => {
      for (let row = 0; row < 2; row++) {
        brush.setTransform(1, 0, 0, 1, (column + .5) * stampSize, (row + .5) * stampSize);
        brush.beginPath();
        if (row === 0) {
          brush.moveTo(-18, 0);
          brush.bezierCurveTo(1, -20, 18, -12, 16, 0);
          brush.bezierCurveTo(16, 14, -3, 16, -18, 0);
        } else {
          brush.moveTo(19, 0);
          brush.quadraticCurveTo(4, 3, 0, 16);
          brush.quadraticCurveTo(-3, 3, -17, 0);
          brush.quadraticCurveTo(-3, -3, 0, -16);
          brush.quadraticCurveTo(4, -3, 19, 0);
        }
        brush.lineWidth = 3;
        brush.strokeStyle = edge;
        brush.stroke();
        brush.fillStyle = fill;
        brush.fill();
        brush.beginPath();
        brush.ellipse(4, -4, 5, 2.6, -.25, 0, Math.PI * 2);
        brush.fillStyle = highlight;
        brush.fill();
      }
      brush.setTransform(1, 0, 0, 1, column * stampSize, 2.5 * stampSize);
      const streak = brush.createLinearGradient(0, 0, stampSize, 0);
      streak.addColorStop(0, fill + '00');
      streak.addColorStop(.75, fill + '70');
      streak.addColorStop(1, highlight + 'b0');
      brush.fillStyle = streak;
      brush.beginPath();
      brush.moveTo(0, 0);
      brush.lineTo(stampSize, -stampSize * .36);
      brush.lineTo(stampSize, stampSize * .36);
      brush.closePath();
      brush.fill();
    });
    return image;
  }

  function getSurface() {
    if (surface) return surface;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;
    atlas = makeAtlas();
    if (!atlas) return null;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'score-particles';
    canvas.style.cssText = 'position:fixed;display:block;pointer-events:none;z-index:20';
    surface = { canvas, context };
    return surface;
  }

  function updateGeometry(run) {
    const { canvas, sources } = run;
    const viewport = { width: root.innerWidth, height: root.innerHeight };
    const target = run.inlet.getBoundingClientRect();
    if (!visible(target, viewport)) return false;
    const targetX = target.left + target.width / 2;
    const targetY = target.top + target.height / 2;

    let sourceVisible = false;
    for (const source of sources) {
      const rect = source.cell.getBoundingClientRect();
      sourceVisible ||= visible(rect, viewport);
      source.size = clamp(Math.min(rect.width, rect.height), 24, 82);
      source.x = clamp(rect.left + rect.width / 2, -6, viewport.width + 6);
      source.y = clamp(rect.top + rect.height / 2, -6, viewport.height + 6);
    }
    if (!sourceVisible) return false;

    run.particles ??= makeParticles(sources, viewport.width, targetX, targetY);
    let left = targetX, right = targetX, top = targetY, bottom = targetY;
    for (const p of run.particles) {
      const { source } = p;
      p.radius = clamp(source.size * .116, 2.8, 6.2) * p.size;
      p.offsetX = p.cos * source.size * p.spread;
      p.offsetY = p.sin * source.size * p.spread;
      p.x = source.x + p.offsetX;
      p.y = source.y + p.offsetY;
      const dx = targetX - p.x;
      const dy = targetY - p.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const bend = clamp(distance * .20, 15, 95) * p.bend / distance;
      const controlX = p.x + dx * .31 - dy * bend;
      const controlY = p.y + dy * .48 + dx * bend - Math.min(32, distance * .18);
      p.linearX = 2 * (controlX - p.x);
      p.linearY = 2 * (controlY - p.y);
      p.quadX = dx - p.linearX;
      p.quadY = dy - p.linearY;
      // A quadratic curve stays inside the bounds of its endpoints and control point.
      left = Math.min(left, source.x, p.x, controlX);
      right = Math.max(right, source.x, p.x, controlX);
      top = Math.min(top, source.y, p.y, controlY);
      bottom = Math.max(bottom, source.y, p.y, controlY);
    }

    run.left = Math.max(0, Math.floor(left - 14));
    run.top = Math.max(0, Math.floor(top - 14));
    const width = Math.max(1, Math.min(viewport.width, Math.ceil(right + 14)) - run.left);
    const height = Math.max(1, Math.min(viewport.height, Math.ceil(bottom + 14)) - run.top);
    const scale = Math.min(root.devicePixelRatio || 1, 1.5, Math.sqrt(750000 / (width * height)));
    const pixelWidth = Math.max(1, Math.round(width * scale));
    const pixelHeight = Math.max(1, Math.round(height * scale));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    canvas.style.left = run.left + 'px';
    canvas.style.top = run.top + 'px';
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    run.scaleX = pixelWidth / width;
    run.scaleY = pixelHeight / height;
    run.dirty = false;
    return true;
  }

  function makeParticles(sources, viewportWidth, targetX, targetY) {
    const random = randomSequence();
    // Keep every cleared tile represented, with extra accents on smaller matches.
    const budget = Math.max(sources.length, viewportWidth < 600 ? 32 : 48);
    const total = Math.min(budget, sources.length * 4);
    return sources.flatMap((source, index) => {
      const count = Math.floor(total * (index + 1) / sources.length) - Math.floor(total * index / sources.length);
      const distance = Math.hypot(targetX - source.x, targetY - source.y);
      const spin = random() * Math.PI * 2;
      return Array.from({ length: count }, (_, slot) => {
        const angle = spin + slot / count * Math.PI * 2;
        const color = source.tile?.special === 'rainbow' ? (index + slot * 2) % palette.length : source.tile?.type;
        const sparkle = slot === 2 || (color === 4 && slot % 2 === 0);
        return {
          source, cos: Math.cos(angle), sin: Math.sin(angle),
          spriteX: (palette[color] ? color : 3) * stampSize,
          spriteY: sparkle ? stampSize : 0,
          size: slot === 0 ? 1 : .57 + random() * .32,
          spread: .16 + random() * .12,
          delay: index % 5 * 5 + slot * 8 + random() * 14,
          burst: 68 + random() * 22,
          duration: 226 + Math.min(distance * .18, 100) + random() * 32,
          bend: (random() > .48 ? 1 : -1) * (.7 + random() * .55),
          weight: 1 / (sources.length * count),
          arrived: false,
        };
      });
    });
  }

  function drawParticle(run, p, age) {
    const { context, scaleX, scaleY } = run;
    let x, y, cos, sin, radius, opacity, trail = 0;
    if (age < p.burst) {
      const bloom = 1 - (1 - age / p.burst) ** 2;
      x = p.source.x + p.offsetX * bloom;
      y = p.source.y + p.offsetY * bloom;
      cos = p.cos;
      sin = p.sin;
      radius = p.radius * (.55 + .45 * bloom);
      opacity = Math.min(1, .2 + bloom);
    } else {
      const t = (age - p.burst) / p.duration;
      const head = t * t * (2.25 - 1.25 * t);
      const tail = Math.max(0, head - .022 - t * .023);
      x = p.x + head * (p.linearX + head * p.quadX);
      y = p.y + head * (p.linearY + head * p.quadY);
      const dx = p.linearX + (head + tail) * p.quadX;
      const dy = p.linearY + (head + tail) * p.quadY;
      const length = Math.sqrt(dx * dx + dy * dy) || 1;
      cos = dx / length;
      sin = dy / length;
      trail = Math.min(30, length * (head - tail));
      radius = p.radius * (1 - .45 * t ** 3);
      opacity = 1;
    }

    context.setTransform(scaleX * cos, scaleY * sin, -scaleX * sin, scaleY * cos,
      (x - run.left) * scaleX, (y - run.top) * scaleY);
    context.globalAlpha = opacity;
    if (trail > radius) {
      context.drawImage(atlas, p.spriteX, 2 * stampSize, stampSize, stampSize,
        -trail, -radius * .65, trail, radius * 1.3);
    }
    const half = radius * 1.92;
    context.drawImage(atlas, p.spriteX, p.spriteY, stampSize, stampSize, -half, -half, 2 * half, 2 * half);
  }

  function finish(run, deliver) {
    if (active !== run) return;
    active = null;
    root.cancelAnimationFrame(run.frame);
    root.clearTimeout(run.deadline);
    run.cleanup?.();
    run.canvas.remove();
    run.context.setTransform(1, 0, 0, 1, 0, 0);
    run.context.clearRect(0, 0, run.canvas.width, run.canvas.height);
    try {
      if (deliver) run.onArrival?.(1);
    } finally {
      run.resolve();
    }
  }

  function drawFrame(run, now) {
    if (active !== run) return;
    if (document.hidden || motion.matches || (run.dirty && !updateGeometry(run))) {
      finish(run, true);
      return;
    }

    run.context.setTransform(1, 0, 0, 1, 0, 0);
    run.context.clearRect(0, 0, run.canvas.width, run.canvas.height);
    let arrivedWeight = 0;
    for (const particle of run.particles) {
      if (particle.arrived) continue;
      const age = now - run.started - particle.delay;
      if (age < 0) continue;
      if (age >= particle.burst + particle.duration) {
        particle.arrived = true;
        arrivedWeight += particle.weight;
        run.remaining--;
      } else {
        drawParticle(run, particle, age);
      }
    }

    if (!run.remaining) {
      finish(run, true);
      return;
    }
    if (arrivedWeight > 0) {
      run.fraction = Math.min(1 - Number.EPSILON, run.fraction + arrivedWeight);
      run.onArrival?.(run.fraction);
    }
    if (active === run) run.frame = root.requestAnimationFrame(run.tick);
  }

  async function fly({ cells, tiles, inlet, onArrival }) {
    cancel();
    if (document.hidden || motion.matches || !cells.length || !inlet) {
      onArrival?.(1);
      return;
    }

    const layer = getSurface();
    if (!layer) {
      onArrival?.(1);
      return;
    }

    return new Promise(resolve => {
      const sources = cells.map((cell, index) => ({ cell, tile: tiles[index] }));
      const run = { ...layer, inlet, sources, onArrival, resolve, fraction: 0 };
      active = run;
      if (!updateGeometry(run)) {
        finish(run, true);
        return;
      }

      document.body.append(run.canvas);
      run.tick = time => drawFrame(run, time);
      run.remaining = run.particles.length;
      run.started = root.performance.now();
      const invalidate = () => { run.dirty = true; };
      const visibility = () => {
        if (document.hidden || motion.matches) finish(run, true);
      };
      const viewport = root.visualViewport;
      root.addEventListener('resize', invalidate, { passive: true });
      root.addEventListener('scroll', invalidate, { capture: true, passive: true });
      viewport?.addEventListener('resize', invalidate, { passive: true });
      viewport?.addEventListener('scroll', invalidate, { passive: true });
      document.addEventListener('visibilitychange', visibility);
      motion.addEventListener?.('change', visibility);
      run.cleanup = () => {
        root.removeEventListener('resize', invalidate);
        root.removeEventListener('scroll', invalidate, true);
        viewport?.removeEventListener('resize', invalidate);
        viewport?.removeEventListener('scroll', invalidate);
        document.removeEventListener('visibilitychange', visibility);
        motion.removeEventListener?.('change', visibility);
      };

      run.frame = root.requestAnimationFrame(run.tick);
      run.deadline = root.setTimeout(() => finish(run, true), 700);
    });
  }

  function cancel() {
    if (active) finish(active, false);
  }

  root.ScoreParticles = { fly, cancel };
})(window);
