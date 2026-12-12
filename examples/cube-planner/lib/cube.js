export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const COLORS = { U: '白', R: '红', F: '绿', D: '黄', L: '橙', B: '蓝' };
export const DEMO_SCRAMBLE = ['R', 'U2', "F'", 'R2', 'U', 'F2'];

// Each corner lists offsets into the six row-major faces in U R F D L B order.
// The first sticker belongs to U or D in the solved state. The other two
// stickers follow the same winding for every corner.
const corners = [
  [3, 4, 9], // URF
  [2, 8, 17], // UFL
  [0, 16, 21], // ULB
  [1, 20, 5], // UBR
  [13, 11, 6], // DFR
  [12, 19, 10], // DLF
  [14, 23, 18], // DBL
  [15, 7, 22], // DRB
];
const cornerColors = corners.map((corner) =>
  corner.map((sticker) => FACES[Math.floor(sticker / 4)]).join(''),
);
const fixedCorner = 6; // Only U, R and F turn, so the yellow-blue-orange corner stays fixed.
const firstCode = 65;
const solved = corners.map((_, index) => String.fromCharCode(firstCode + index * 3)).join('');

const quarterTurns = [
  { face: 'U', sources: [3, 0, 1, 2, 4, 5, 6, 7], twists: [0, 0, 0, 0, 0, 0, 0, 0] },
  { face: 'R', sources: [4, 1, 2, 0, 7, 5, 6, 3], twists: [2, 0, 0, 1, 1, 0, 0, 2] },
  { face: 'F', sources: [1, 5, 2, 3, 0, 4, 6, 7], twists: [1, 2, 0, 0, 2, 1, 0, 0] },
];
const moves = quarterTurns.flatMap(({ face, sources, twists }) => {
  let move = { sources, twists };
  return ['', '2', "'"].map((suffix) => {
    const named = { name: face + suffix, face, ...move };
    move = {
      sources: sources.map((source) => move.sources[source]),
      twists: sources.map((source, index) => (move.twists[source] + twists[index]) % 3),
    };
    return named;
  });
});
const movesByName = new Map(moves.map((move) => [move.name, move]));
const twistedSymbols = [0, 1, 2].map((amount) =>
  Array.from({ length: 24 }, (_, value) =>
    String.fromCharCode(firstCode + value - (value % 3) + ((value + amount) % 3)),
  ),
);

function readCorners(stickers) {
  const counts = new Map(FACES.map((face) => [face, 0]));
  for (const sticker of stickers) {
    if (!counts.has(sticker)) throw new Error('请先录入全部 24 格。');
    counts.set(sticker, counts.get(sticker) + 1);
  }
  const wrongCounts = FACES.filter((face) => counts.get(face) !== 4);
  if (wrongCounts.length) {
    const summary = wrongCounts.map((face) => COLORS[face] + counts.get(face)).join('、');
    throw new Error(`每色应有 4 格。请检查 ${summary}。`);
  }

  const seen = new Set();
  let state = '';
  let totalTwist = 0;
  for (const corner of corners) {
    const colors = corner.map((index) => stickers[index]);
    const twist = colors.findIndex((face) => face === 'U' || face === 'D');
    const ordered = colors[twist] + colors[(twist + 1) % 3] + colors[(twist + 2) % 3];
    const cubie = cornerColors.indexOf(ordered);
    if (cubie < 0 || seen.has(cubie)) throw new Error('角块配色有误。请核对六面的方向与颜色。');
    seen.add(cubie);
    state += String.fromCharCode(firstCode + cubie * 3 + twist);
    totalTwist += twist;
  }
  if (state[fixedCorner] !== solved[fixedCorner]) {
    throw new Error('请将黄、橙、蓝角放在左下后方，黄朝下、橙朝左、蓝朝后。');
  }
  if (totalTwist % 3 !== 0) throw new Error('角块朝向组合无效。请核对六面录入。');
  return state;
}

function turn(state, { sources, twists }) {
  let next = '';
  for (let position = 0; position < corners.length; position += 1) {
    const symbol = state.charCodeAt(sources[position]) - firstCode;
    next += twistedSymbols[twists[position]][symbol];
  }
  return next;
}

function invert(move) {
  if (move.endsWith('2')) return move;
  if (move.endsWith("'")) return move[0];
  return move + "'";
}

function trace(state, visited) {
  const path = [];
  for (let entry = visited.get(state); entry; entry = visited.get(entry.parent)) {
    path.push(entry.move.name);
  }
  return path;
}

export function solveStickers(stickers) {
  const start = readCorners(stickers);
  if (start === solved) return [];

  // Meet in the middle to avoid storing all 3,674,160 fixed-corner states.
  const fromStart = { frontier: [start], visited: new Map([[start, null]]) };
  const fromSolved = { frontier: [solved], visited: new Map([[solved, null]]) };
  let active = fromStart;
  let other = fromSolved;
  while (active.frontier.length) {
    const nextLayer = [];
    for (const state of active.frontier) {
      const lastFace = active.visited.get(state)?.move.face;
      for (const move of moves) {
        // Any consecutive turns of one face can be replaced by a single move.
        if (move.face === lastFace) continue;
        const next = turn(state, move);
        if (active.visited.has(next)) continue;
        active.visited.set(next, { parent: state, move });
        if (other.visited.has(next)) {
          return [
            ...trace(next, fromStart.visited).reverse(),
            ...trace(next, fromSolved.visited).map(invert),
          ];
        }
        nextLayer.push(next);
      }
    }
    active.frontier = nextLayer;
    [active, other] = [other, active];
  }
  throw new Error('无法求解。请核对贴纸颜色。');
}

export function applyMoves(stickers, sequence) {
  let state = readCorners(stickers);
  for (const move of sequence) {
    const operation = movesByName.get(move);
    if (!operation) throw new Error(`不支持的转动 ${move}`);
    state = turn(state, operation);
  }
  const result = Array(24);
  for (const [position, corner] of corners.entries()) {
    const value = state.charCodeAt(position) - firstCode;
    const colors = cornerColors[Math.floor(value / 3)];
    for (let index = 0; index < corner.length; index += 1) {
      result[corner[(index + (value % 3)) % 3]] = colors[index];
    }
  }
  return result;
}

export function solvedStickers() {
  return FACES.flatMap((face) => Array(4).fill(face));
}
