(function (root) {
  'use strict';

  const defaults = { rows: 8, cols: 8, types: 6, rng: Math.random };
  const tileBonus = { row: 35, col: 35, bomb: 55, rainbow: 75 };

  function settings(options) {
    return { ...defaults, ...options };
  }

  function seededRandom(seed) {
    let state = seed >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ (state >>> 15), state | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeTile(type, special = null) {
    return { type, special };
  }

  function matchType(tile) {
    return tile && tile.special !== 'rainbow' ? tile.type : -1;
  }

  function findRuns(board, { rows, cols }) {
    const runs = [];
    function scan(lineCount, lineLength, origin, stride, direction) {
      for (let line = 0; line < lineCount; line++) {
        let offset = 0;
        while (offset < lineLength) {
          const start = origin(line) + offset * stride;
          const type = matchType(board[start]);
          let end = offset + 1;
          if (type !== -1) {
            while (end < lineLength && matchType(board[start + (end - offset) * stride]) === type) {
              end++;
            }
            if (end - offset >= 3) {
              const cells = Array.from({ length: end - offset }, (_, i) => start + i * stride);
              runs.push({ cells, direction });
            }
          }
          offset = end;
        }
      }
    }

    scan(rows, cols, row => row * cols, 1, 'row');
    scan(cols, rows, col => col, cols, 'col');
    return runs;
  }

  function groupRuns(runs, size) {
    const groups = [];
    const touching = Array(size);
    for (const run of runs) {
      const neighbors = new Set(run.cells.map(index => touching[index]).filter(Boolean));
      const group = { cells: new Set(run.cells), runs: [run] };
      for (const other of neighbors) {
        for (const index of other.cells) group.cells.add(index);
        group.runs.push(...other.runs);
        groups.splice(groups.indexOf(other), 1);
      }
      for (const index of group.cells) touching[index] = group;
      groups.push(group);
    }
    return groups;
  }

  function chooseSpecial(group, board, preferred) {
    const longest = group.runs.reduce((best, run) => run.cells.length > best.cells.length ? run : best);
    const special = longest.cells.length >= 5 ? 'rainbow'
      : group.runs.length > 1 ? 'bomb'
      : longest.cells.length === 4 ? longest.direction : null;
    if (!special) return null;

    const shape = special === 'rainbow' ? longest.cells : [...group.cells];
    const center = longest.cells[Math.floor((longest.cells.length - 1) / 2)];
    const intersection = shape.find(index => group.runs.filter(run => run.cells.includes(index)).length > 1);
    const candidates = [...preferred, intersection, center, ...shape];
    const index = candidates.find(cell => shape.includes(cell) && !board[cell].special);
    return index === undefined ? null : { index, tile: makeTile(board[index].type, special) };
  }

  function area(index, rowRadius, colRadius, { rows, cols }) {
    const centerRow = Math.floor(index / cols);
    const centerCol = index % cols;
    const cells = [];
    for (let row = Math.max(0, centerRow - rowRadius); row <= Math.min(rows - 1, centerRow + rowRadius); row++) {
      for (let col = Math.max(0, centerCol - colRadius); col <= Math.min(cols - 1, centerCol + colRadius); col++) {
        cells.push(row * cols + col);
      }
    }
    return cells;
  }

  function affectedCells(board, index, special, config, cleared) {
    switch (special) {
      case 'row': return area(index, 0, config.cols, config);
      case 'col': return area(index, config.rows, 0, config);
      case 'bomb': return area(index, 1, 1, config);
      case 'rainbow': {
        const counts = Array(config.types).fill(0);
        board.forEach((tile, cell) => {
          if (tile && !cleared.has(cell) && tile.special !== 'rainbow') counts[tile.type]++;
        });
        const color = counts.indexOf(Math.max(...counts));
        return board.flatMap((tile, cell) => tile?.type === color && tile.special !== 'rainbow' ? [cell] : []);
      }
      default: return [];
    }
  }

  function completeStep(board, seeds, created, config, effects = [], converted = new Map()) {
    const protectedCells = new Set(created.map(item => item.index));
    const cleared = new Set();
    const activated = new Set(effects.map(effect => effect.index));

    function mark(index) {
      if (board[index] && !protectedCells.has(index)) cleared.add(index);
    }

    seeds.forEach(mark);
    for (const index of cleared) {
      const special = converted.get(index) ?? board[index].special;
      if (!special || activated.has(index)) continue;
      activated.add(index);
      effects.push({ index, special });
      affectedCells(board, index, special, config, cleared).forEach(mark);
    }

    const counts = Array(config.types).fill(0);
    for (const index of cleared) counts[board[index].type]++;
    const score = cleared.size * 10 + created.reduce((total, item) => total + tileBonus[item.tile.special], 0);
    return { cleared: [...cleared], created, effects, counts, score };
  }

  function matchStep(board, config, preferred = []) {
    const runs = findRuns(board, config);
    if (!runs.length) return null;

    const groups = groupRuns(runs, board.length);
    const created = groups.map(group => chooseSpecial(group, board, preferred)).filter(Boolean);
    const seeds = groups.flatMap(group => [...group.cells]);
    return completeStep(board, seeds, created, config);
  }

  function specialPair(first, second) {
    return first.special === 'rainbow' || second.special === 'rainbow' || Boolean(first.special && second.special);
  }

  function specialSwap(board, first, second, config) {
    const firstTile = board[first];
    const secondTile = board[second];
    const effects = [{ index: first, special: firstTile.special }, { index: second, special: secondTile.special }]
      .filter(effect => effect.special);
    const seeds = [first, second];
    const converted = new Map();

    if (firstTile.special === 'rainbow' && secondTile.special === 'rainbow') {
      board.forEach((_, index) => seeds.push(index));
    } else if (firstTile.special === 'rainbow' || secondTile.special === 'rainbow') {
      const partner = firstTile.special === 'rainbow' ? secondTile : firstTile;
      board.forEach((tile, index) => {
        if (tile.type !== partner.type || tile.special === 'rainbow') return;
        seeds.push(index);
        if (partner.special && !tile.special) {
          const row = Math.floor(index / config.cols);
          const col = index % config.cols;
          const special = partner.special === 'bomb' ? 'bomb' : (row + col) % 2 === 0 ? 'row' : 'col';
          converted.set(index, special);
        }
      });
    } else if (firstTile.special === 'bomb' && secondTile.special === 'bomb') {
      seeds.push(...area(second, 2, 2, config));
    } else {
      const radius = firstTile.special === 'bomb' || secondTile.special === 'bomb' ? 1 : 0;
      seeds.push(...area(second, radius, config.cols, config));
      seeds.push(...area(second, config.rows, radius, config));
    }

    if (firstTile.special === 'rainbow' && secondTile.special && secondTile.special !== 'rainbow') {
      seeds.push(...affectedCells(board, second, secondTile.special, config, new Set(seeds)));
    } else if (secondTile.special === 'rainbow' && firstTile.special && firstTile.special !== 'rainbow') {
      seeds.push(...affectedCells(board, first, firstTile.special, config, new Set(seeds)));
    }

    return completeStep(board, seeds, [], config, effects, converted);
  }

  function adjacent(board, first, second, { cols }) {
    if (!Number.isInteger(first) || !Number.isInteger(second) || !board[first] || !board[second]) return false;
    const dx = Math.abs(first % cols - second % cols);
    const dy = Math.abs(Math.floor(first / cols) - Math.floor(second / cols));
    return dx + dy === 1;
  }

  function trySwap(board, first, second, options) {
    const config = settings(options);
    if (!adjacent(board, first, second, config)) return null;

    const swapped = board.slice();
    [swapped[first], swapped[second]] = [swapped[second], swapped[first]];
    const step = specialPair(swapped[first], swapped[second])
      ? specialSwap(swapped, first, second, config)
      : matchStep(swapped, config, [second, first]);
    return step ? { board: swapped, step } : null;
  }

  function findStep(board, options) {
    return matchStep(board, settings(options));
  }

  function applyStep(board, step, options) {
    const { rows, cols, types, rng } = settings(options);
    const working = board.slice();
    for (const index of step.cleared) working[index] = null;
    for (const change of step.created) working[change.index] = change.tile;

    const drops = [];
    for (let col = 0; col < cols; col++) {
      let writeRow = rows - 1;
      for (let readRow = rows - 1; readRow >= 0; readRow--) {
        const from = readRow * cols + col;
        const tile = working[from];
        if (!tile) continue;

        const to = writeRow * cols + col;
        working[to] = tile;
        if (from !== to) drops.push({ from, to, tile });
        writeRow--;
      }

      const fillCount = writeRow + 1;
      for (let row = writeRow; row >= 0; row--) {
        const from = (row - fillCount) * cols + col;
        const to = row * cols + col;
        const tile = makeTile(Math.floor(rng() * types));
        working[to] = tile;
        drops.push({ from, to, tile });
      }
    }
    return { board: working, drops };
  }

  function wouldMatch(board, index, partner, { rows, cols }) {
    const type = matchType(board[partner]);
    if (type === -1) return false;
    const row = Math.floor(index / cols);
    const col = index % cols;
    function count(dRow, dCol) {
      let total = 0;
      let nextRow = row + dRow;
      let nextCol = col + dCol;
      while (nextRow >= 0 && nextRow < rows && nextCol >= 0 && nextCol < cols) {
        const next = nextRow * cols + nextCol;
        const tile = board[next === partner ? index : next];
        if (matchType(tile) !== type) break;
        total++;
        nextRow += dRow;
        nextCol += dCol;
      }
      return total;
    }
    return count(0, -1) + count(0, 1) >= 2 || count(-1, 0) + count(1, 0) >= 2;
  }

  function findMove(board, options) {
    const config = settings(options);
    const { rows, cols } = config;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const neighbors = [];
        if (col + 1 < cols) neighbors.push(index + 1);
        if (row + 1 < rows) neighbors.push(index + cols);
        for (const other of neighbors) {
          if (!board[index] || !board[other]) continue;
          if (specialPair(board[index], board[other]) ||
              wouldMatch(board, index, other, config) || wouldMatch(board, other, index, config)) {
            return [index, other];
          }
        }
      }
    }
    return null;
  }

  function createBoard(options) {
    const config = settings(options);
    const { rows, cols, types, rng } = config;
    if (![rows, cols, types].every(Number.isInteger) || rows < 3 || cols < 3 || types < 2) {
      throw new RangeError('A board requires at least three rows, three columns, and two tile types.');
    }

    for (let attempt = 0; attempt < 64; attempt++) {
      const board = [];
      for (let index = 0; index < rows * cols; index++) {
        const row = Math.floor(index / cols);
        const col = index % cols;
        const horizontal = col >= 2 && board[index - 1].type === board[index - 2].type ? board[index - 1].type : -1;
        const vertical = row >= 2 && board[index - cols].type === board[index - 2 * cols].type ? board[index - cols].type : -1;
        const candidates = Array.from({ length: types }, (_, type) => type)
          .filter(type => type !== horizontal && type !== vertical);
        if (!candidates.length) break;
        board.push(makeTile(candidates[Math.floor(rng() * candidates.length)]));
      }
      if (board.length === rows * cols && findMove(board, config)) return board;
    }

    const board = Array.from({ length: rows * cols }, (_, i) => makeTile((Math.floor(i / cols) + i % cols) % types));
    // This opening pattern has a guaranteed move between the rightmost tiles in its first two rows.
    [0, 0, 1].forEach((type, col) => { board[col] = makeTile(type); });
    [1, 1, 0].forEach((type, col) => { board[cols + col] = makeTile(type); });
    return board;
  }

  function shuffleBoard(board, options) {
    const config = settings(options);
    const shuffled = board.slice();
    for (let attempt = 0; attempt < 128; attempt++) {
      for (let index = shuffled.length - 1; index > 0; index--) {
        const other = Math.floor(config.rng() * (index + 1));
        [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
      }
      if (!findRuns(shuffled, config).length && findMove(shuffled, config)) return shuffled;
    }
    return createBoard(config);
  }

  const engine = { createBoard, trySwap, applyStep, findStep, findMove, shuffleBoard, seededRandom };
  if (typeof module === 'object' && module.exports) module.exports = engine;
  else root.Match3 = engine;
})(globalThis);
