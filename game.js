'use strict';

const { areas, levels, tileNames } = TuantuanLevels;
const storageKey = 'tuantuan-park-v1';
const columns = 8;
const tileCount = 64;
const specials = { row: '横向彩带', col: '纵向彩带', bomb: '花火', rainbow: '彩虹糖' };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const byId = id => document.getElementById(id);
const board = byId('board');
const boardEffects = byId('effects');
const scoreMeter = byId('score-meter');
const scoreInlet = byId('score-inlet');
const scoreReadout = byId('score');
const scoreFormat = new Intl.NumberFormat('zh-CN');
const dialog = byId('dialog');
const dialogBody = byId('dialog-body');
const riverArt = byId('river-art');
const riverStops = byId('river-stops');
const riverFloat = byId('river-float');
const riverTransition = byId('river-transition');
const riverWash = riverTransition.firstElementChild;
const masthead = document.querySelector('.masthead');
const riverBends = [
  36, 29, 43, 62, 72, 61, 42, 28, 36, 55, 70, 62,
  46, 30, 34, 51, 67, 72, 57, 40,
];

function loadProgress() {
  const progress = { results: {}, music: true, effects: true, session: null };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!saved || typeof saved !== 'object') return progress;
    for (const { id } of levels) {
      const result = saved.results?.[id];
      if (Number.isInteger(result?.stars) && result.stars >= 1 && result.stars <= 3 && Number.isFinite(result.score)) {
        progress.results[id] = result;
      }
    }
    progress.music = saved.music !== false;
    progress.effects = saved.effects !== false;
    const session = saved.session;
    const level = levels.find(item => item.id === session?.id);
    if (level && Number.isInteger(session.moves) && session.moves > 0 && session.moves <= level.moves &&
        Number.isFinite(session.score) && session.score >= 0 &&
        Array.isArray(session.counts) && session.counts.length === tileNames.length &&
        session.counts.every(count => Number.isFinite(count) && count >= 0) &&
        Array.isArray(session.board) && session.board.length === tileCount && session.board.every(tile =>
          Number.isInteger(tile?.type) && tile.type >= 0 && tile.type < tileNames.length &&
          (tile.special === null || Object.hasOwn(specials, tile.special)))) {
      progress.session = session;
    }
  } catch {
    // Browser storage can be blocked or cleared without affecting the current game.
  }
  return progress;
}

const progress = loadProgress();
TuantuanAudio.setMusic(progress.music);
TuantuanAudio.setEffects(progress.effects);

let screen = 'map';
let game = null;
let selected = null;
let hinted = [];
let busy = false;
let turn = 0;
let pointer = null;
let skipPointerClick = false;
let dialogKind = '';
let focusedTile = 0;
let inletGlowTimer;
let riverSize = '';
let cancelLevelEntry;
let pressedRiverKey;

function saveProgress() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(progress));
  } catch {
    // Progress remains available for the lifetime of this page.
  }
}

function highestUnlocked() {
  return levels.find(level => !progress.results[level.id])?.id ?? levels.at(-1).id;
}

function currentLevelId(unlocked = highestUnlocked()) {
  const saved = progress.session?.id;
  return saved && saved <= unlocked ? saved : unlocked;
}

function starsMarkup(stars) {
  return `<span class="stars" aria-label="${stars} 颗星"><span aria-hidden="true">${'★'.repeat(stars)}<i>${'☆'.repeat(3 - stars)}</i></span></span>`;
}

function renderMap() {
  const unlocked = highestUnlocked();
  const currentId = currentLevelId(unlocked);
  byId('map-progress').textContent = `已通过 ${Object.keys(progress.results).length} / ${levels.length} 关`;
  riverStops.style.setProperty('--river-count', levels.length);
  riverStops.innerHTML = levels.map((level, index) => {
    const result = progress.results[level.id];
    const locked = level.id > unlocked;
    const current = level.id === currentId;
    const resumed = current && level.id === progress.session?.id;
    const state = resumed ? '继续本局' : locked ? '待解锁' : '可挑战';
    const status = result ? `${result.stars} 颗星${resumed ? '，继续本局' : ''}` : state;
    const x = riverBends[index % riverBends.length];
    const firstInArea = levels[index - 1]?.area !== level.area;
    const areaLabel = firstInArea ? `<span class="river-area">${areas.find(area => area.id === level.area).name}</span>` : '';
    return `<li class="river-stop ${level.area}${x > 50 ? ' label-left' : ''}" style="--river-x:${x}%;--river-index:${index}">
      <button type="button" class="river-key${current ? ' current' : ''}${result ? ' complete' : ''}" data-action="level" data-level="${level.id}"
        aria-label="第 ${level.id} 关，${level.name}，${status}" ${current ? 'aria-current="step"' : ''} ${locked ? 'disabled' : ''}>
        <span class="river-key-base" aria-hidden="true"></span>
        <span class="river-key-face" aria-hidden="true"><span class="river-number">${String(level.id).padStart(2, '0')}</span>${locked ? '<span class="river-lock"></span>' : ''}</span>
      </button>
      <div class="river-label" aria-hidden="true">${areaLabel}<strong>${level.name}</strong>${result ? starsMarkup(result.stars) : ''}${!result || resumed ? `<span class="river-state">${state}</span>` : ''}</div>
    </li>`;
  }).join('');
  drawRiver();
}

function levelKey(id) {
  return riverStops.querySelector(`[data-level="${id}"]`);
}

function mapCamera(center = (masthead.offsetHeight + window.innerHeight) / 2) {
  const bottom = document.documentElement.scrollHeight - window.innerHeight;
  return y => Math.max(0, Math.min(y - center, bottom));
}

function locateRiverLevel(id, focus = true) {
  const button = levelKey(id);
  if (!button) return;
  const rect = button.getBoundingClientRect();
  window.scrollTo(0, mapCamera()(window.scrollY + rect.top + rect.height / 2));
  if (focus) button.focus({ preventScroll: true });
}

function drawRiver() {
  if (screen !== 'map' || !window.RiverMap) return;
  const frame = riverArt.getBoundingClientRect();
  const size = `${frame.width}×${frame.height}@${window.devicePixelRatio}`;
  if (!frame.width || !frame.height || size === riverSize) return;
  const stops = Array.from(riverStops.children, row => {
    const key = row.firstElementChild.getBoundingClientRect();
    return { x: key.left + key.width / 2 - frame.left, y: key.top + key.height / 2 - frame.top };
  });
  RiverMap.draw(riverArt, stops);
  riverSize = size;
}

if (window.ResizeObserver) {
  const riverResize = new ResizeObserver(drawRiver);
  riverResize.observe(riverArt);
} else {
  window.addEventListener('resize', drawRiver);
}

function releaseRiverKey(event) {
  if (!pressedRiverKey || (event && event.pointerId !== pressedRiverKey.pointerId)) return;
  pressedRiverKey.button.classList.remove('is-pressed');
  pressedRiverKey = null;
}

riverStops.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || event.pointerType === 'mouse' || cancelLevelEntry) return;
  const button = event.target.closest('.river-key:not(:disabled)');
  if (!button) return;
  releaseRiverKey();
  pressedRiverKey = { button, pointerId: event.pointerId };
  button.classList.add('is-pressed');
});
window.addEventListener('pointerup', releaseRiverKey);
window.addEventListener('pointercancel', releaseRiverKey);
riverStops.addEventListener('lostpointercapture', releaseRiverKey);
window.addEventListener('blur', () => releaseRiverKey());

function pressLevel(button) {
  if (cancelLevelEntry || button.disabled) return;
  const id = Number(button.dataset.level);
  if (reducedMotion.matches) {
    beginLevel(id, true);
    return;
  }

  const face = button.querySelector('.river-key-face');
  const timer = setTimeout(openLevel, 350);
  button.classList.add('is-rebounding');
  face.addEventListener('animationend', finishRebound);
  cancelLevelEntry = () => {
    clearTimeout(timer);
    face.removeEventListener('animationend', finishRebound);
    button.classList.remove('is-rebounding');
    cancelLevelEntry = null;
  };

  function finishRebound(event) {
    if (event.animationName === 'river-rebound') openLevel();
  }

  function openLevel() {
    cancelLevelEntry();
    beginLevel(id, true);
  }
}

function showScreen(next, mapOrigin) {
  cancelLevelEntry?.();
  releaseRiverKey();
  turn += 1;
  ScoreParticles.cancel();
  clearTimeout(inletGlowTimer);
  scoreMeter.classList.remove('receiving');
  busy = false;
  selected = null;
  hinted = [];
  if (pointer?.pair) releasePair(pointer.pair);
  pointer = null;
  board.classList.remove('moving');
  board.getAnimations?.().forEach(animation => animation.cancel());
  if (screen === 'game') board.replaceChildren();
  if (dialog.open) dialog.close();
  boardEffects.replaceChildren();
  screen = next;
  for (const name of ['map', 'game']) byId(name).hidden = name !== next;
  document.body.dataset.screen = next;
  if (next === 'map') {
    renderMap();
    locateRiverLevel(mapOrigin ?? currentLevelId(), !riverTransition.open);
  } else {
    window.scrollTo(0, 0);
  }
}

function checkpoint(state = game) {
  progress.session = { ...state, board: state.board.slice(), counts: state.counts.slice() };
  saveProgress();
}

function beginLevel(id, resume = false) {
  const level = levels.find(item => item.id === id);
  if (!level || id > highestUnlocked()) return;
  showScreen('game');
  document.fonts?.load('1em "Lilita One"').catch(() => {});
  focusedTile = 0;
  game = resume && progress.session?.id === id ? {
    ...progress.session, board: progress.session.board.slice(), counts: progress.session.counts.slice(),
  } : { id, board: Match3.createBoard(), moves: level.moves, score: 0, counts: Array(tileNames.length).fill(0) };
  byId('level-area').textContent = areas.find(area => area.id === level.area).name;
  byId('level-title').textContent = `第 ${id} 关 · ${level.name}`;
  byId('level-note').textContent = level.description;
  setStatus('交换相邻图案，连成三个就能消除。');
  if (id === 1 && game.score === 0 && !progress.results[id]) {
    hinted = Match3.findMove(game.board) ?? [];
    setStatus('先试试交换闪亮的这两个图案。');
  }
  renderStats();
  renderBoard();
  checkpoint();
  byId('level-title').focus({ preventScroll: true });
}

function fadeRiver(opacity, duration) {
  const from = Number(riverWash.style.opacity);
  riverWash.style.opacity = String(opacity);
  return riverWash.animate([{ opacity: from }, { opacity }], {
    duration, fill: 'backwards', easing: 'ease-in-out',
  }).finished.catch(() => {});
}

function driftDownstream(from, to, duration) {
  const route = window.RiverMap?.route?.(riverArt, from - 1, to - 1);
  if (!route || route.length < 2) {
    locateRiverLevel(to, false);
    return Promise.resolve();
  }

  const bounds = riverArt.getBoundingClientRect();
  const mapTop = bounds.top + window.scrollY;
  const camera = mapCamera(bounds.top + route[0].y);
  const viewportWidth = window.innerWidth;
  const distance = route.at(-1).distance;
  const started = performance.now();
  let segment = 1;
  riverFloat.hidden = false;

  return new Promise(resolve => {
    function frame(now) {
      if (reducedMotion.matches || window.innerWidth !== viewportWidth) {
        locateRiverLevel(to, false);
        resolve();
        return;
      }
      const t = Math.max(0, Math.min(1, (now - started) / duration));
      const traveled = distance * t * t * (3 - 2 * t);
      while (segment < route.length - 1 && route[segment].distance < traveled) segment++;
      const a = route[segment - 1];
      const b = route[segment];
      const along = (traveled - a.distance) / (b.distance - a.distance);
      const x = a.x + (b.x - a.x) * along;
      const y = a.y + (b.y - a.y) * along;
      const heading = Math.atan2(a.x - b.x, b.y - a.y);
      riverFloat.style.transform = `translate3d(${x}px,${y}px,0) rotate(${heading}rad)`;
      const scroll = camera(mapTop + y);
      if (Math.abs(window.scrollY - scroll) >= 1) window.scrollTo(0, scroll);
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    }
    frame(started);
  });
}

riverTransition.addEventListener('cancel', event => event.preventDefault());
riverTransition.addEventListener('wheel', event => event.preventDefault(), { passive: false });

async function enterNextLevel() {
  const from = game?.id;
  const to = from + 1;
  if (riverTransition.open || !from || to > highestUnlocked()) return;

  const moving = !reducedMotion.matches;
  riverWash.style.opacity = '0';
  riverTransition.showModal();
  const stopWater = TuantuanAudio.playRiver(moving ? 1.30 : 0.32);
  try {
    await fadeRiver(1, moving ? 180 : 115);
    if (moving) {
      showScreen('map', from);
      await Promise.all([fadeRiver(0, 235), driftDownstream(from, to, 745)]);
      await fadeRiver(1, 150);
    }
    beginLevel(to, true);
    await fadeRiver(0, moving ? 220 : 165);
  } finally {
    stopWater?.();
    riverFloat.hidden = true;
    riverTransition.close();
    if (screen === 'game') byId('level-title').focus({ preventScroll: true });
  }
}

function pieceMarkup(tile) {
  if (tile.special === 'rainbow') return '<span class="token rainbow" aria-hidden="true"></span>';
  return `<span class="token token-${tile.type}" aria-hidden="true"><i></i></span>${tile.special ? `<span class="special special-${tile.special}" aria-hidden="true"></span>` : ''}`;
}

function renderBoard() {
  if (!board.children.length) {
    board.innerHTML = game.board.map((_, index) =>
      `<button class="cell" type="button" data-cell="${index}"><span class="piece" aria-hidden="true"></span></button>`
    ).join('');
  }
  game.board.forEach((tile, index) => {
    const cell = board.children[index];
    cell.tabIndex = index === focusedTile ? 0 : -1;
    cell.classList.remove('lit', 'lit-special');
    const art = `${tile.type}-${tile.special}`;
    if (cell.dataset.art === art) return;
    cell.dataset.art = art;
    cell.firstElementChild.innerHTML = pieceMarkup(tile);
    const row = Math.floor(index / columns) + 1;
    const column = index % columns + 1;
    const label = tile.special === 'rainbow' ? specials.rainbow : `${tileNames[tile.type]}${tile.special ? `，${specials[tile.special]}` : ''}`;
    cell.setAttribute('aria-label', `第 ${row} 行第 ${column} 列，${label}`);
  });
  renderSelection();
}

function renderSelection() {
  for (const [index, cell] of Array.from(board.children).entries()) {
    cell.classList.toggle('selected', selected === index);
    cell.classList.toggle('hinted', hinted.includes(index));
    cell.setAttribute('aria-pressed', String(selected === index));
  }
}

function renderScore(value, target) {
  const filled = Math.min(target, value);
  scoreReadout.textContent = scoreFormat.format(value);
  scoreMeter.style.setProperty('--score-fill', `${100 * filled / target}%`);
  scoreMeter.setAttribute('aria-valuenow', filled);
  scoreMeter.setAttribute('aria-valuetext', `${value} 分，目标 ${target} 分`);
}

function renderCollections() {
  const level = levels[game.id - 1];
  const goals = Object.entries(level.collect).map(([type, total]) => ({
    title: `收集${tileNames[type]}`, count: game.counts[type], total, art: pieceMarkup({ type, special: null }),
  }));
  byId('goals').innerHTML = goals.map(({ title, count, total, art }) => `<div class="goal${count >= total ? ' reached' : ''}">${art}<div class="goal-content"><span>${title}</span><strong>${Math.min(count, total)} / ${total}</strong><progress value="${count}" max="${total}" aria-label="${title}"></progress></div></div>`).join('');
}

function renderStats() {
  const target = levels[game.id - 1].score;
  byId('moves').textContent = game.moves;
  byId('moves').classList.toggle('low', game.moves <= 5);
  byId('score-target').textContent = scoreFormat.format(target);
  scoreMeter.setAttribute('aria-valuemax', target);
  renderScore(game.score, target);
  renderCollections();
}

function collectScore(step, points, finalScore, currentTurn) {
  const target = levels[game.id - 1].score;
  const initial = finalScore - points;
  return ScoreParticles.fly({
    cells: step.cleared.map(index => board.children[index]),
    tiles: step.cleared.map(index => game.board[index]),
    inlet: scoreInlet,
    onArrival(fraction) {
      if (turn !== currentTurn) return;
      const value = fraction === 1 ? finalScore : initial + Math.floor(points * fraction);
      if (value === game.score) return;
      if (!reducedMotion.matches && !document.hidden) {
        scoreMeter.classList.add('receiving');
        clearTimeout(inletGlowTimer);
        inletGlowTimer = setTimeout(() => scoreMeter.classList.remove('receiving'), 240);
      }
      game.score = value;
      renderScore(value, target);
    },
  });
}

function setStatus(text) {
  byId('status').textContent = text;
}

function animate(element, frames, duration, easing = 'cubic-bezier(.24,.72,.34,1)') {
  if (reducedMotion.matches || duration === 0) return Promise.resolve();
  return element.animate(frames, { duration, easing, fill: 'backwards' }).finished.catch(() => {});
}

function swapPair(from, to) {
  const source = board.children[from];
  const target = board.children[to];
  const a = source.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  board.classList.add('moving');
  source.firstElementChild.style.zIndex = 4;
  target.firstElementChild.style.zIndex = 3;
  return { to, pieces: [source.firstElementChild, target.firstElementChild], dx: b.left - a.left, dy: b.top - a.top };
}

// The same path is used under the finger and after release, including on a reversal.
function swapPose(pair, progress, index) {
  const sign = index === 0 ? 1 : -1;
  const lift = reducedMotion.matches ? 0 : Math.sin(Math.PI * Math.max(0, Math.min(1, progress)));
  const x = sign * (pair.dx * progress + pair.dy * .065 * lift);
  const y = sign * (pair.dy * progress - pair.dx * .065 * lift);
  const scale = 1 + lift * (index === 0 ? .045 : -.035);
  return `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
}

function releasePair(pair) {
  for (const piece of pair.pieces) {
    piece.style.removeProperty('transform');
    piece.style.removeProperty('z-index');
  }
  board.classList.remove('moving');
}

function settlePair(pair, start, end, duration) {
  // A damped spring sampled for compositor playback. The last frame lands exactly on the grid.
  return Promise.all(pair.pieces.map((piece, index) => {
    const frames = Array.from({ length: 19 }, (_, sample) => {
      const t = sample / 18;
      const spring = t === 1 ? 1 : 1 - Math.exp(-6 * t) * (Math.cos(5 * t) + .9 * Math.sin(5 * t));
      return { transform: swapPose(pair, start + (end - start) * spring, index) };
    });
    piece.style.transform = swapPose(pair, end, index);
    return animate(piece, frames, duration, 'linear');
  }));
}

async function animateSwap(pair, start, valid) {
  if (!reducedMotion.matches) {
    if (valid) {
      if (start < .999) await settlePair(pair, start, 1, 95 + 145 * (1 - start));
    } else {
      const peak = Math.max(.86, start);
      if (peak > start) {
        await Promise.all(pair.pieces.map((piece, index) => {
          const transform = value => ({ transform: swapPose(pair, value, index) });
          piece.style.transform = swapPose(pair, peak, index);
          return animate(piece, [transform(start), transform((start + peak) / 2), transform(peak)], 155 * (peak - start), 'ease-in-out');
        }));
      }
      await settlePair(pair, peak, 0, 220);
    }
  }
}

function animateDrops(drops) {
  const cells = board.children;
  const pitch = cells[columns].offsetTop - cells[0].offsetTop;
  return Promise.all(drops.map(({ from, to }) => {
    const rows = Math.floor(to / columns) - Math.floor(from / columns);
    const tile = cells[to].firstElementChild;
    return animate(tile, [
      { transform: `translateY(${-pitch * rows}px)`, opacity: from < 0 ? .15 : 1, easing: 'cubic-bezier(.24,.02,.54,1)' },
      { transform: `translateY(${Math.min(2.5, pitch * .045)}px) scale(1.015,.985)`, opacity: 1, offset: .79, easing: 'ease-out' },
      { transform: 'none', opacity: 1 },
    ], 155 + Math.min(rows, 8) * 17, 'linear');
  }));
}

const comboWords = ['Good!', 'Great!', 'Excellent!'];

function makeBurst(step, combo) {
  const word = document.createElement('span');
  word.className = 'burst';
  if (combo === 1) {
    word.classList.add('special-caption');
    word.textContent = step.effects.length ? '甜蜜爆发！' : '甜蜜礼物！';
    return word;
  }

  const tier = Math.min(combo - 2, comboWords.length - 1);
  const text = comboWords[tier];
  word.dataset.tier = tier + 1;
  for (let index = 0; index < text.length; index++) {
    const letter = document.createElement('span');
    letter.textContent = text[index];
    // Set the letters on a shallow arch, then stagger their first bounce.
    const position = 2 * index / (text.length - 1) - 1;
    letter.style.setProperty('--lift', `${((position * position - 1) * .09).toFixed(3)}em`);
    letter.style.setProperty('--tilt', `${(position * 5).toFixed(1)}deg`);
    letter.style.animationDelay = `${index * 8}ms`;
    word.append(letter);
  }
  return word;
}

boardEffects.addEventListener('animationend', event => {
  if (event.target.parentNode === boardEffects) event.target.remove();
});

function animateClear(step, combo) {
  if (!reducedMotion.matches && (combo > 1 || step.effects.length || step.created.length)) {
    const effects = document.createDocumentFragment();
    for (const { index, special } of step.effects.slice(0, 6)) {
      const flash = document.createElement('span');
      flash.className = `flash flash-${special}`;
      flash.style.setProperty('--x', `${(index % columns + 0.5) * 100 / columns}%`);
      flash.style.setProperty('--y', `${(Math.floor(index / columns) + 0.5) * 100 / columns}%`);
      effects.append(flash);
    }
    effects.append(makeBurst(step, combo));
    boardEffects.append(effects);
  }
  return Promise.all(step.cleared.map(index => {
    const cell = board.children[index];
    cell.classList.add(step.effects.length ? 'lit-special' : 'lit');
    return animate(cell.firstElementChild, [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(1.10)', opacity: 1, offset: .22 },
      { transform: 'scale(.48)', opacity: .2, offset: .70 },
      { transform: 'scale(.12)', opacity: 0 },
    ], 175);
  }));
}

function isAdjacent(a, b) {
  return (Math.abs(a - b) === 1 && Math.floor(a / columns) === Math.floor(b / columns)) || Math.abs(a - b) === columns;
}

function resolveMove(previous, result) {
  const state = { ...previous, board: result.board, moves: previous.moves - 1 };
  const cascades = [];
  let step = result.step;
  while (step) {
    const combo = cascades.length + 1;
    const points = Math.round(step.score * (1 + Math.min(combo - 1, 5) * 0.25));
    state.score += points;
    state.counts = state.counts.map((count, type) => count + (step.counts[type] || 0));
    const next = Match3.applyStep(state.board, step);
    cascades.push({ step, combo, points, score: state.score, counts: state.counts, next });
    state.board = next.board;
    step = Match3.findStep(state.board);
  }

  const level = levels[state.id - 1];
  const won = state.score >= level.score && Object.entries(level.collect).every(([type, total]) => state.counts[type] >= total);
  const finished = won || state.moves === 0;
  const shuffled = !finished && !Match3.findMove(state.board);
  if (shuffled) state.board = Match3.shuffleBoard(state.board);
  return { state, cascades, won, finished, shuffled };
}

async function swap(a, b, pair = null, start = 0) {
  if (busy || screen !== 'game' || !game.moves || !isAdjacent(a, b)) return;
  const currentTurn = ++turn;
  busy = true;
  selected = null;
  hinted = [];
  renderSelection();
  const result = Match3.trySwap(game.board, a, b);
  const resolved = result && resolveMove(game, result);
  let stars = 0;
  if (resolved) {
    // Save the accepted move before playing animations so a reload resumes at a stable board.
    if (resolved.finished) stars = recordResult(resolved.state, resolved.won);
    else checkpoint(resolved.state);
  }
  TuantuanAudio.play(result ? 'swap' : 'invalid');
  pair ??= swapPair(a, b);
  await animateSwap(pair, start, Boolean(result));
  if (turn !== currentTurn) return;
  releasePair(pair);
  if (!result) {
    setStatus('这次没有连成三个，再试一组吧。');
    busy = false;
    return;
  }
  game.board = result.board;
  game.moves = resolved.state.moves;
  renderBoard();
  renderStats();
  for (const { step, combo, points, score, counts, next } of resolved.cascades) {
    game.counts = counts;
    renderCollections();
    setStatus(combo > 1 ? `${combo} 连消` : '消除成功');
    TuantuanAudio.play(step.effects.length || step.created.length ? 'special' : 'match', combo);
    const flight = collectScore(step, points, score, currentTurn);
    await animateClear(step, combo);
    if (turn !== currentTurn) return;
    game.board = next.board;
    renderBoard();
    await Promise.all([animateDrops(next.drops), flight]);
    if (turn !== currentTurn) return;
    setStatus(combo > 1 ? `${combo} 连消 · +${points} 分` : `消除成功 · +${points} 分`);
  }
  if (resolved.finished) {
    finishLevel(resolved.won, stars);
    return;
  }
  if (resolved.shuffled) {
    game.board = resolved.state.board;
    renderBoard();
    TuantuanAudio.play('shuffle');
    setStatus('棋盘已重新排列，可以继续玩啦。');
    await animate(board, [{ opacity: 0.35, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], 300);
    if (turn !== currentTurn) return;
  }
  busy = false;
}

function recordResult(state, won) {
  let stars = 0;
  if (won) {
    const level = levels[state.id - 1];
    const rating = state.score + state.moves * 30;
    stars = rating >= level.stars[2] ? 3 : rating >= level.stars[1] ? 2 : 1;
    const best = progress.results[state.id];
    progress.results[state.id] = { stars: Math.max(stars, best?.stars ?? 0), score: Math.max(state.score, best?.score ?? 0) };
  }
  progress.session = null;
  saveProgress();
  return stars;
}

function finishLevel(won, stars) {
  TuantuanAudio.play(won ? 'win' : 'lose');
  const next = won && game.id < levels.length;
  showDialog('result', `<div class="result-art ${won ? 'won' : ''}"><img src="assets/picnic.jpg" alt=""><span aria-hidden="true">${won ? '♥' : '✿'}</span></div>
    <h2 id="dialog-title">${won ? (next ? '过关啦！' : '我们走完全程啦！') : '差一点就成功啦'}</h2>
    ${won ? starsMarkup(stars) : ''}
    <p>${won ? `获得 ${game.score.toLocaleString('zh-CN')} 分，${next ? '下一关已经解锁。' : '谢谢你和团团、圆圆一起玩！'}` : '步数用完了。团团和圆圆陪你再试一次。'}</p>
    <div class="dialog-actions"><button type="button" class="pill primary" data-action="${next ? 'next' : won ? 'map' : 'retry'}">${next ? '下一关' : won ? '查看地图' : '再试一次'}</button>
    ${!won || next ? '<button type="button" class="pill outline" data-action="map">关卡地图</button>' : ''}</div>`);
}

function showDialog(kind, markup) {
  cancelLevelEntry?.();
  cancelGesture();
  dialogKind = kind;
  dialogBody.innerHTML = markup;
  if (!dialog.open) dialog.showModal();
}

function settings() {
  showDialog('settings', `<h2 id="dialog-title">设置</h2>
    <label class="toggle"><span>背景音乐</span><input type="checkbox" name="music" ${progress.music ? 'checked' : ''}><span class="switch" aria-hidden="true"></span></label>
    <label class="toggle"><span>游戏音效</span><input type="checkbox" name="effects" ${progress.effects ? 'checked' : ''}><span class="switch" aria-hidden="true"></span></label>
    <div class="dialog-actions"><button class="pill primary" type="button" data-action="close">完成</button></div>`);
}

function help() {
  showDialog('help', `<h2 id="dialog-title">怎么玩</h2>
    <ul class="help-list"><li>点按两个相邻图案，或朝相邻格滑动。连成三个相同图案就能消除。</li>
    <li>直线连四个会出现横向或纵向彩带，拐角相交会出现花火，直线连五个会出现彩虹糖。</li>
    <li>消除特殊图案可以触发它的效果。彩虹糖和任意图案交换，会消除整盘同色图案。两个特殊图案也可以直接交换。</li>
    <li>在步数用完前完成分数和收集目标。剩下的步数越多，越容易拿到三颗星。</li></ul>
    <div class="dialog-actions"><button class="pill primary" type="button" data-action="close">知道了</button></div>`);
}

function selectCell(index) {
  if (busy || pointer || !game.moves) return;
  hinted = [];
  if (selected !== null && isAdjacent(selected, index)) {
    void swap(selected, index);
    return;
  }
  TuantuanAudio.play('tap');
  selected = selected === index ? null : index;
  renderSelection();
}

function focusCell(cell) {
  if (cell === board.children[focusedTile]) return;
  board.children[focusedTile].tabIndex = -1;
  focusedTile = Number(cell.dataset.cell);
  cell.tabIndex = 0;
}

board.addEventListener('focusin', event => {
  if (event.target.matches('[data-cell]')) focusCell(event.target);
});
board.addEventListener('keydown', event => {
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
  if (!Object.hasOwn(offsets, event.key) || !event.target.matches('[data-cell]')) return;
  event.preventDefault();
  const from = Number(event.target.dataset.cell);
  const target = from + offsets[event.key];
  if (target >= 0 && target < tileCount && isAdjacent(from, target)) board.children[target].focus();
});
board.addEventListener('pointerdown', event => {
  const cell = event.target.closest('[data-cell]');
  if (!cell || !event.isPrimary || event.button !== 0 || pointer) return;
  skipPointerClick = busy;
  if (busy) return;
  TuantuanAudio.unlock();
  pointer = {
    id: event.pointerId, from: Number(cell.dataset.cell), x: event.clientX, y: event.clientY,
    axis: null, dragged: false, pair: null, progress: 0,
  };
  cell.setPointerCapture(event.pointerId);
});

function trackPointer(event) {
  if (pointer?.id !== event.pointerId) return;
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  if (!pointer.dragged) {
    if (distance < 5) return;
    pointer.dragged = true;
    selected = null;
    hinted = [];
    renderSelection();
  }
  if (distance < 3) pointer.axis = null;
  if (!pointer.axis && distance >= 3) pointer.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
  const horizontal = pointer.axis === 'x';
  const travel = pointer.axis ? (horizontal ? dx : dy) : 0;
  const to = pointer.from + Math.sign(travel) * (horizontal ? 1 : columns);
  if (pointer.pair && pointer.pair.to !== to) {
    releasePair(pointer.pair);
    pointer.pair = null;
  }
  pointer.progress = 0;
  if (to < 0 || to >= tileCount || !isAdjacent(pointer.from, to)) return;
  pointer.pair ??= swapPair(pointer.from, to);
  const pitch = Math.abs(horizontal ? pointer.pair.dx : pointer.pair.dy);
  pointer.progress = Math.min(1, Math.abs(travel) / pitch);
  pointer.pair.pieces.forEach((piece, index) => {
    piece.style.transform = swapPose(pointer.pair, pointer.progress, index);
  });
}

async function returnGesture(gesture) {
  if (!gesture.pair) return;
  busy = true;
  const currentTurn = turn;
  await settlePair(gesture.pair, gesture.progress, 0, 125 + 70 * gesture.progress);
  if (turn !== currentTurn) return;
  releasePair(gesture.pair);
  busy = false;
}

function cancelGesture(event) {
  if (!pointer || (event?.pointerId != null && pointer.id !== event.pointerId)) return;
  const gesture = pointer;
  pointer = null;
  skipPointerClick = true;
  void returnGesture(gesture);
}

board.addEventListener('pointermove', trackPointer);
board.addEventListener('pointerup', event => {
  if (pointer?.id !== event.pointerId) return;
  trackPointer(event);
  const gesture = pointer;
  pointer = null;
  if (!gesture.dragged) return;
  skipPointerClick = true;
  if (!gesture.pair) return;
  const pitch = Math.abs(gesture.pair.dx || gesture.pair.dy);
  const threshold = Math.min(16, pitch * .33);
  if (gesture.progress * pitch >= threshold) {
    void swap(gesture.from, gesture.pair.to, gesture.pair, gesture.progress);
  } else {
    void returnGesture(gesture);
  }
});
board.addEventListener('pointercancel', cancelGesture);
board.addEventListener('lostpointercapture', cancelGesture);
window.addEventListener('blur', cancelGesture);

dialog.addEventListener('cancel', event => {
  if (dialogKind === 'result') {
    event.preventDefault();
    showScreen('map');
  }
});
dialog.addEventListener('change', event => {
  if (event.target.name === 'music') {
    progress.music = event.target.checked;
    TuantuanAudio.setMusic(progress.music);
  } else if (event.target.name === 'effects') {
    progress.effects = event.target.checked;
    TuantuanAudio.setEffects(progress.effects);
    TuantuanAudio.play('tap');
  } else return;
  saveProgress();
});

document.addEventListener('click', event => {
  if (riverTransition.open) return;
  const target = event.target.closest('button');
  if (!target) return;
  if (target.matches('[data-cell]')) {
    if (event.detail === 0 || !skipPointerClick) selectCell(Number(target.dataset.cell));
    return;
  }
  const action = target.dataset.action;
  if (!action) return;
  TuantuanAudio.unlock();
  if (action !== 'next') TuantuanAudio.play('tap');
  switch (action) {
    case 'map': showScreen('map'); break;
    case 'level': pressLevel(target); break;
    case 'settings': settings(); break;
    case 'help': help(); break;
    case 'close': dialog.close(); break;
    case 'hint':
      if (busy) break;
      TuantuanAudio.play('hint');
      hinted = Match3.findMove(game.board) ?? [];
      selected = null;
      renderSelection();
      setStatus('试试交换闪亮的这两个图案。');
      break;
    case 'restart':
      showDialog('restart', '<h2 id="dialog-title">重新开始这关？</h2><p>本局的分数和步数会重置。</p><div class="dialog-actions"><button type="button" class="pill primary" data-action="retry">重新开始</button><button type="button" class="pill outline" data-action="close">继续本局</button></div>');
      break;
    case 'retry': beginLevel(game.id); break;
    case 'next': void enterNextLevel(); break;
  }
});

history.scrollRestoration = 'manual';
showScreen('map');
