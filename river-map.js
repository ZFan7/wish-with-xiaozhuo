(() => {
  'use strict';

  const routes = new WeakMap();

  function seededRandom() {
    let seed = 8129;
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function sampleCreek(stops, width, height) {
    const first = stops[0];
    const last = stops.at(-1);
    const half = Math.min(76, Math.max(37, width * .118));
    const knots = [
      { x: first.x + width * .10, y: -140 },
      ...stops,
      { x: last.x - width * .08, y: height + 140 },
    ];
    const points = [];
    const stopIndices = [];
    let distance = 0;
    for (let i = 0; i < knots.length - 1; i++) {
      if (i > 0) stopIndices.push(points.length);
      const a = knots[i];
      const b = knots[i + 1];
      const prev = knots[Math.max(0, i - 1)];
      const next = knots[Math.min(i + 2, knots.length - 1)];
      const dy = b.y - a.y;
      const m0 = (b.x - prev.x) * dy / (b.y - prev.y);
      const m1 = (next.x - a.x) * dy / (next.y - a.y);
      const samples = Math.ceil(dy / 5);
      for (let j = 0; j < samples; j++) {
        const t = j / samples;
        const squared = t * t;
        const cubed = squared * t;
        const x = (2 * cubed - 3 * squared + 1) * a.x + (cubed - 2 * squared + t) * m0
          + (-2 * cubed + 3 * squared) * b.x + (cubed - squared) * m1;
        const y = a.y + dy * t;
        const dx = (6 * squared - 6 * t) * (a.x - b.x) + (3 * squared - 4 * t + 1) * m0
          + (3 * squared - 2 * t) * m1;
        const ddx = (12 * t - 6) * (a.x - b.x) + (6 * t - 4) * m0 + (6 * t - 2) * m1;
        const tangent = Math.hypot(dx, dy);
        const breadth = half * (1 + .12 * Math.sin(y / 117) + .06 * Math.cos(y / 59));
        const previous = points.at(-1);
        if (previous) distance += Math.hypot(x - previous.x, y - previous.y);
        const radius = tangent ** 3 / Math.abs(dy * ddx);
        const squeeze = Math.max(0, 1 - .84 * radius / (breadth + 19));
        points.push({ x, y, nx: dy / tangent, ny: -dx / tangent, breadth, distance,
          leftBend: ddx < 0 ? squeeze : 0, rightBend: ddx > 0 ? squeeze : 0 });
      }
    }
    // Narrow only the inside of each tight bend, easing the change along the banks.
    const reach = (half + 19) * 1.25;
    let start = 0;
    for (const p of points) {
      while (points[start].distance < p.distance - reach) start++;
      let left = 0;
      let right = 0;
      for (let i = start; i < points.length && points[i].distance < p.distance + reach; i++) {
        const q = points[i];
        const fade = .5 + .5 * Math.cos(Math.PI * (q.distance - p.distance) / reach);
        left = Math.max(left, q.leftBend * fade);
        right = Math.max(right, q.rightBend * fade);
      }
      p.left = 1 - left;
      p.right = 1 - right;
    }
    return { points, stopIndices };
  }

  function across(point, fraction, padding = 0) {
    return (point.breadth + padding) * fraction * (fraction < 0 ? point.left : point.right);
  }

  function ribbon(points, inner, outer, padding = 0, shift = 0) {
    const shape = new Path2D();
    for (const p of points) {
      const offset = across(p, inner, padding) + shift;
      shape.lineTo(p.x + p.nx * offset, p.y + p.ny * offset + shift);
    }
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      const offset = across(p, outer, padding) + shift;
      shape.lineTo(p.x + p.nx * offset, p.y + p.ny * offset + shift);
    }
    shape.closePath();
    return shape;
  }

  function verticalPaint(ctx, height, colors) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    return gradient;
  }

  function dot(ctx, x, y, rx, ry, color, angle = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function paintLand(ctx, width, height, random) {
    ctx.fillStyle = verticalPaint(ctx, height, ['#edf3d6', '#dcebd6', '#ecf0d1', '#f4ead3']);
    ctx.fillRect(0, 0, width, height);
    for (let y = -60; y < height + 70; y += 61) {
      for (const side of [0, 1]) {
        const x = width * (.02 + side * .55 + random() * .38);
        const radius = width * (.10 + random() * .27);
        const tint = ctx.createRadialGradient(x, y, 2, x, y, radius);
        tint.addColorStop(0, random() > .4 ? '#a7ca9a57' : '#fff6ccad');
        tint.addColorStop(1, '#e9f5c600');
        ctx.fillStyle = tint;
        ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      }
    }
  }

  function paintStream(ctx, points, height, random) {
    ctx.fillStyle = '#769a7940';
    ctx.fill(ribbon(points, -1, 1, 17, 3));
    ctx.fillStyle = verticalPaint(ctx, height, ['#a7cb9a', '#9fc4a6', '#a9c99a', '#bdcb94']);
    ctx.fill(ribbon(points, -1, 1, 16));
    ctx.fillStyle = verticalPaint(ctx, height, ['#e1d9a9', '#dcd8b2', '#e4d8ac', '#ecdbb1']);
    ctx.fill(ribbon(points, -1, 1, 10));
    ctx.fillStyle = '#8ac1ae';
    ctx.fill(ribbon(points, -1, 1, 3));

    const water = ribbon(points, -1, 1);
    ctx.fillStyle = verticalPaint(ctx, height, ['#b6e5dc', '#9ad9d9', '#9bcbd5', '#b2dbd9', '#c3e6d9']);
    ctx.fill(water);
    ctx.fillStyle = verticalPaint(ctx, height, ['#f0fcdf96', '#edffec8a', '#e3f8ef58', '#f0fae77a']);
    ctx.fill(ribbon(points, -1, -.64));
    ctx.fillStyle = '#e1f6e664';
    ctx.fill(ribbon(points, .70, 1));
    ctx.fillStyle = '#6bbfbe29';
    ctx.fill(ribbon(points, -.5, .55));

    ctx.save();
    ctx.clip(water);
    ctx.lineCap = 'round';
    for (let i = 12; i < points.length - 12; i += 3 + Math.floor(random() * 4)) {
      const p = points[i];
      const offset = across(p, random() * 1.62 - .81);
      ctx.save();
      ctx.translate(p.x + p.nx * offset, p.y + p.ny * offset);
      ctx.rotate(Math.atan2(p.ny, p.nx));
      const span = 4 + 16 * random();
      ctx.lineWidth = 1 + random();
      ctx.strokeStyle = '#f6fff1a8';
      ctx.beginPath();
      ctx.moveTo(-span / 2, 0);
      ctx.quadraticCurveTo(0, 2 + span * .12, span / 2, 1);
      ctx.stroke();
      if (random() > .56) {
        ctx.strokeStyle = '#55aab16b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-span * .3, 4);
        ctx.quadraticCurveTo(0, 6, span * .28, 5);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (let i = 28; i < points.length - 20; i += 19) {
      const p = points[i];
      const offset = across(p, i % 2 ? .81 : -.78);
      const x = p.x + p.nx * offset;
      const y = p.y + p.ny * offset;
      dot(ctx, x + 1, y + 2, 9, 3.5, '#629a8e56', -.4);
      dot(ctx, x, y, 8, 4.5, '#85b97d', -.42);
      dot(ctx, x - 1, y - 1, 5.4, 2.2, '#a3ce8c', -.42);
      if (i % 3 === 1) dot(ctx, x + 2, y - 2, 2.7, 2.2, '#fbe4d9');
    }
    ctx.restore();
  }

  function tuft(ctx, x, y, size, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, size * .11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - size * .08, y - size * .45, x - size * .48, y - size * .61);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + size * .14, y - size * .54, x + size * .03, y - size);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + size * .33, y - size * .43, x + size * .58, y - size * .51);
    ctx.stroke();
  }

  function paintBanks(ctx, points, width, random) {
    const petals = ['#ffdfb1', '#fbccd4', '#fff8d9', '#e9d9f2'];
    for (let i = 20; i < points.length - 12; i += 4 + Math.floor(random() * 5)) {
      const p = points[i];
      for (const side of [-1, 1]) {
        const offset = across(p, side, 12) + side * random() * Math.min(43, width * .08);
        const x = p.x + p.nx * offset;
        const y = p.y + p.ny * offset;
        if (x < 3 || x > width - 3) continue;
        const size = 5 + random() * 9;
        const choice = random();
        if (choice < .22) {
          dot(ctx, x + 1, y + 1.7, size * .75, size * .31, '#7b9c8c59', -.2);
          dot(ctx, x, y - 1, size * .68, size * .34, '#c2d1bd', -.22);
          dot(ctx, x - 1, y - 2, size * .47, size * .19, '#e6e8ce', -.22);
        } else if (choice < .64) {
          tuft(ctx, x, y + 4, size, choice > .4 ? '#799e70a3' : '#88ad7bb8');
        } else {
          const color = petals[Math.floor(random() * petals.length)];
          const radius = size * .18;
          tuft(ctx, x, y + size * .6, size * .8, '#83a87aa6');
          for (let petal = 0; petal < 5; petal++) {
            const angle = petal * Math.PI * .4;
            dot(ctx, x + Math.cos(angle) * radius * 1.2, y + Math.sin(angle) * radius * 1.2, radius, radius * .85, color, angle);
          }
          dot(ctx, x, y, radius * .64, radius * .58, '#c89763');
        }
      }
    }
  }

  function draw(canvas, stops) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height || !stops.length) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(1900000 / (width * height)));
    const pixelWidth = Math.max(1, Math.round(width * scale));
    const pixelHeight = Math.max(1, Math.round(height * scale));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    const random = seededRandom();
    const path = sampleCreek(stops, width, height);
    paintLand(ctx, width, height, random);
    paintStream(ctx, path.points, height, random);
    paintBanks(ctx, path.points, width, random);
    routes.set(canvas, path);
  }

  function route(canvas, fromIndex, toIndex) {
    const path = routes.get(canvas);
    if (!path || !Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return [];
    const { points, stopIndices } = path;
    const from = stopIndices[fromIndex];
    const to = stopIndices[toIndex];
    if (from === undefined || to === undefined) return [];
    const samples = points.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (from > to) samples.reverse();
    const start = points[from].distance;
    return samples.map(({ x, y, distance }) => ({ x, y, distance: Math.abs(distance - start) }));
  }

  window.RiverMap = { draw, route };
})();
