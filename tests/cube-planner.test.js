import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMoves,
  DEMO_SCRAMBLE,
  solvedStickers,
  solveStickers,
} from '../examples/cube-planner/lib/cube.js';
import { captureFace, recognizeFace } from '../examples/cube-planner/lib/scan.js';

function photoFixture(stickers, { centerX = 95, centerY = 71, exposure = 1, seamWidth = 2 } = {}) {
  const width = 192;
  const height = 144;
  const data = new Uint8ClampedArray(width * height * 4);
  const swatches = {
    U: [236, 234, 228],
    R: [201, 35, 49],
    F: [28, 170, 62],
    D: [227, 213, 30],
    L: [233, 112, 22],
    B: [25, 72, 187],
    '': [26, 24, 23],
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      const row = dy < 0 ? 0 : 1;
      const col = dx < 0 ? 0 : 1;
      const inside = Math.abs(dx) < 50 && Math.abs(dy) < 50;
      const seam = seamWidth > 0 && (Math.abs(dx) <= seamWidth || Math.abs(dy) <= seamWidth);
      const rgb = inside && !seam ? swatches[stickers[row * 2 + col]] : [26, 24, 23];
      data.set([...rgb.map((channel) => channel * exposure), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

test('clockwise U, R and F match the face orientations used for manual entry', () => {
  const expected = {
    U: ['UUUU', 'BBRR', 'RRFF', 'DDDD', 'FFLL', 'LLBB'],
    R: ['UFUF', 'RRRR', 'FDFD', 'DBDB', 'LLLL', 'UBUB'],
    F: ['UULL', 'URUR', 'FFFF', 'RRDD', 'LDLD', 'BBBB'],
  };
  for (const [face, faces] of Object.entries(expected)) {
    const stickers = faces.join('').split('');
    assert.deepEqual(applyMoves(solvedStickers(), [face]), stickers);
    assert.deepEqual(solveStickers(stickers), [face + "'"]);
  }
});

test('solutions restore the demonstration scramble and a ten-move state', () => {
  const solved = solvedStickers();
  const demo = applyMoves(solved, DEMO_SCRAMBLE);
  const tenMoves = [...'UFUUBLBLRRRRDDDFLFLFDBUB'];
  assert.deepEqual(solveStickers(solved), []);
  for (const [stickers, distance] of [
    [demo, 6],
    [tenMoves, 10],
  ]) {
    const solution = solveStickers(stickers);
    assert.equal(solution.length, distance);
    assert.deepEqual(applyMoves(stickers, solution), solved);
  }
});

test('invalid colors and unreachable corner arrangements prompt for correction', () => {
  const incomplete = solvedStickers();
  incomplete[0] = '';
  assert.throws(() => solveStickers(incomplete), /录入全部/);
  incomplete[0] = 'R';
  assert.throws(() => solveStickers(incomplete), /每色应有 4 格/);

  const mirrored = solvedStickers();
  [mirrored[3], mirrored[4]] = [mirrored[4], mirrored[3]];
  assert.throws(() => solveStickers(mirrored), /角块配色/);

  const twisted = solvedStickers();
  [twisted[3], twisted[4], twisted[9]] = [twisted[9], twisted[3], twisted[4]];
  assert.throws(() => solveStickers(twisted), /角块朝向/);

  const wrongGrip = solvedStickers();
  [wrongGrip[14], wrongGrip[23], wrongGrip[18]] = [wrongGrip[18], wrongGrip[14], wrongGrip[23]];
  assert.throws(() => solveStickers(wrongGrip), /左下后方/);
});

test('six photographed faces retain row-major order and make a solvable state', () => {
  const solved = solvedStickers();
  const mixedCube = applyMoves(solved, DEMO_SCRAMBLE);
  const decoded = [];
  for (let offset = 0; offset < mixedCube.length; offset += 4) {
    const expected = mixedCube.slice(offset, offset + 4);
    const captured = photoFixture(expected, { centerX: 101, centerY: 65, exposure: 0.75 });
    const { stickers, areas } = recognizeFace(captured);
    assert.equal(areas.length, 4);
    assert(areas[0].x < areas[1].x && areas[0].y < areas[2].y);
    decoded.push(...stickers);
  }
  assert.deepEqual(decoded, mixedCube);
  assert.deepEqual(applyMoves(decoded, solveStickers(decoded)), solved);
});

test('scan accepts four stickers of one color and rejects a flat or dark frame', () => {
  const blueFace = ['B', 'B', 'B', 'B'];
  assert.deepEqual(recognizeFace(photoFixture(blueFace)).stickers, blueFace);
  assert.deepEqual(recognizeFace(photoFixture(blueFace, { seamWidth: 0 })).stickers, blueFace);

  const invalid = photoFixture(blueFace);
  invalid.data.fill(255);
  const failed = recognizeFace(invalid);
  assert.equal(failed.stickers, null);
  assert.equal(failed.areas.length, 4);
  assert.equal(failed.uniformWithoutEdges, true);
  invalid.data.fill(0);
  assert.equal(recognizeFace(invalid).stickers, null);
  assert.throws(() => recognizeFace({ ...invalid, width: 5 }), /照片尺寸无效/);
});

test('scan retains individual colors when a sticker is dark or seams are faint', () => {
  const faintSeams = ['R', 'R', 'L', 'L'];
  assert.deepEqual(recognizeFace(photoFixture(faintSeams, { seamWidth: 0 })).stickers, faintSeams);
  const missing = ['D', 'R', '', 'B'];
  assert.deepEqual(recognizeFace(photoFixture(missing, { exposure: 0.45 })).stickers, missing);
  const dim = ['U', 'L', 'F', 'B'];
  assert.deepEqual(recognizeFace(photoFixture(dim, { exposure: 0.42 })).stickers, dim);
});

test('camera failures offer manual entry and cancelled captures skip decoding', async () => {
  await assert.rejects(
    captureFace({}, () => true),
    /手填本面/,
  );
  const camera = {
    async takePhoto(options) {
      assert.equal(options.enableSystemPreview, true);
      return {};
    },
  };
  const wx = { media: { createCameraContext: () => camera } };
  await assert.rejects(
    captureFace(wx, () => true),
    /没有返回照片/,
  );
  assert.equal(await captureFace(wx, () => false), undefined);
  camera.takePhoto = async () => {
    throw new DOMException('The system camera closed.', 'AbortError');
  };
  await assert.rejects(
    captureFace(wx, () => true),
    /已取消拍照/,
  );
});
