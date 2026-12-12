import { FACES } from './cube.js';

function stickerColor(red, green, blue) {
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const chroma = high - low;
  if (high < 42) return '';
  if (chroma / high < 0.24) return high >= 90 ? 'U' : '';

  let sector;
  if (high === red) sector = (green - blue) / chroma;
  else if (high === green) sector = 2 + (blue - red) / chroma;
  else sector = 4 + (red - green) / chroma;
  const hue = (sector * 60 + 360) % 360;
  if (hue < 14 || hue >= 342) return 'R';
  if (hue < 42) return high >= 65 ? 'L' : '';
  if (hue < 76) return high >= 65 ? 'D' : '';
  if (hue < 169) return 'F';
  if (hue < 258) return 'B';
  return '';
}

function sampleSticker(data, width, x, y, radius) {
  const votes = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  for (let row = -2; row <= 2; row += 1) {
    for (let col = -2; col <= 2; col += 1) {
      const pixelX = Math.round(x + (col * radius) / 2);
      const pixelY = Math.round(y + (row * radius) / 2);
      const offset = (pixelY * width + pixelX) * 4;
      if (data[offset + 3] < 128) continue;
      const color = stickerColor(data[offset], data[offset + 1], data[offset + 2]);
      if (color) votes[color] += 1;
    }
  }
  let color = FACES[0];
  for (const face of FACES) {
    if (votes[face] > votes[color]) color = face;
  }
  const runnerUp = Math.max(...FACES.filter((face) => face !== color).map((face) => votes[face]));
  const accepted = votes[color] >= 12 && votes[color] - runnerUp >= 4;
  return { color: accepted ? color : '', votes: accepted ? votes[color] : 0 };
}

function brightness(data, width, x, y) {
  const offset = (Math.round(y) * width + Math.round(x)) * 4;
  return Math.max(data[offset], data[offset + 1], data[offset + 2]);
}

function hasSeam(data, width, x, y, spacing, vertical) {
  // A seam can distinguish a same-color face from a flat background.
  let hits = 0;
  for (const position of [-1, -0.65, 0.65, 1]) {
    const px = x + (vertical ? 0 : position * spacing);
    const py = y + (vertical ? position * spacing : 0);
    const value = (offset) =>
      brightness(data, width, px + (vertical ? offset : 0), py + (vertical ? 0 : offset));
    const sides = Math.min(value(-spacing * 0.48), value(spacing * 0.48));
    for (const offset of [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]) {
      if (value(offset * spacing) < sides * 0.8) {
        hits += 1;
        break;
      }
    }
  }
  return hits >= 2;
}

function hasOuterEdge(data, width, height, x, y, spacing) {
  // A centered one-color face can also show its outline against the background.
  const directions = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  let sides = 0;
  for (const [dx, dy] of directions) {
    const edgeX = x + dx * spacing * 2.4;
    const edgeY = y + dy * spacing * 2.4;
    if (edgeX < 1 || edgeX >= width - 1 || edgeY < 1 || edgeY >= height - 1) continue;
    const innerX = x + dx * spacing;
    const innerY = y + dy * spacing;
    for (const direction of [-1, 1]) {
      const offsetX = dy * direction * spacing;
      const offsetY = dx * direction * spacing;
      const outer = brightness(data, width, edgeX + offsetX, edgeY + offsetY);
      const inner = brightness(data, width, innerX + offsetX, innerY + offsetY);
      if (Math.abs(inner - outer) >= Math.max(inner, outer) * 0.28 && Math.max(inner, outer) > 45) {
        sides += 1;
      }
    }
  }
  return sides >= 5;
}

export function recognizeFace({ data, width, height }) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 48 ||
    height < 48 ||
    data?.length !== width * height * 4
  ) {
    throw new Error('照片尺寸无效，请重拍。');
  }
  const shortSide = Math.min(width, height);
  let best;
  let attempt;
  // The guide centers the face. Search a small range around it to accommodate
  // hand motion and differences between the preview crop and still photo.
  for (const yOffset of [0, -0.07, 0.07]) {
    for (const xOffset of [0, -0.07, 0.07]) {
      const x = (width - 1) / 2 + xOffset * shortSide;
      const y = (height - 1) / 2 + yOffset * shortSide;
      for (const scale of [0.19, 0.14, 0.24, 0.11]) {
        const spacing = scale * shortSide;
        const radius = spacing * 0.22;
        const areas = [
          { x: x - spacing, y: y - spacing, radius },
          { x: x + spacing, y: y - spacing, radius },
          { x: x - spacing, y: y + spacing, radius },
          { x: x + spacing, y: y + spacing, radius },
        ];
        const samples = areas.map((area) => sampleSticker(data, width, area.x, area.y, radius));
        const stickers = samples.map((sample) => sample.color);
        const detected = stickers.filter(Boolean);
        const score = samples.reduce((sum, sample) => sum + sample.votes, detected.length * 25);
        const candidate = { score, stickers, areas };
        if (!attempt || score > attempt.score) attempt = candidate;
        if (!detected.length) continue;
        const mixed = detected.some((color) => color !== detected[0]);
        if (
          !mixed &&
          !hasSeam(data, width, x, y, spacing, true) &&
          !hasSeam(data, width, x, y, spacing, false) &&
          !hasOuterEdge(data, width, height, x, y, spacing)
        )
          continue;
        if (!best || score > best.score) best = candidate;
      }
    }
  }
  return {
    stickers: best?.stickers ?? null,
    areas: (best ?? attempt).areas,
    uniformWithoutEdges: !best && attempt.score > 0,
  };
}

export async function captureFace(wx, isCurrent, { systemPreview = true, imageSize = 256 } = {}) {
  const camera = wx.media?.createCameraContext?.();
  if (!camera?.takePhoto) throw new Error('当前设备无法使用乐奇相机，可手填本面。');

  let photo;
  try {
    photo = await camera.takePhoto({ quality: 'normal', enableSystemPreview: systemPreview });
  } catch (error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
      throw new Error('请允许相机权限，或手填本面。');
    }
    if (error?.name === 'AbortError') throw new Error('已取消拍照，可重新打开相机。');
    throw new Error('拍照未完成，请重拍或手填本面。');
  }
  if (!isCurrent()) return;
  if (!photo?.data?.byteLength) throw new Error('相机没有返回照片，请重拍。');

  let bitmap;
  let canvas;
  let pixels;
  try {
    const blob = new Blob([photo.data], { type: photo.mimeType || 'image/webp' });
    bitmap = await createImageBitmap(blob, { resizeWidth: imageSize });
    if (!isCurrent()) return;
    const scale = Math.min(1, imageSize / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    canvas = new Canvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    pixels = ctx.getImageData(0, 0, width, height);
  } catch {
    throw new Error('照片无法读取，请重拍或手填本面。');
  } finally {
    bitmap?.close();
  }
  return { canvas, ...recognizeFace(pixels) };
}

export function drawFacePhoto(context, { canvas, areas }, width, height) {
  const scale = Math.min(width / canvas.width, height / canvas.height);
  const photoWidth = canvas.width * scale;
  const photoHeight = canvas.height * scale;
  const left = (width - photoWidth) / 2;
  const top = (height - photoHeight) / 2;
  context.clearRect(0, 0, width, height);
  context.drawImage(canvas, left, top, photoWidth, photoHeight);

  for (const area of areas) {
    const radius = area.radius * scale;
    const boxX = left + area.x * scale - radius;
    const boxY = top + area.y * scale - radius;
    context.strokeStyle = 'black';
    context.lineWidth = 3;
    context.strokeRect(boxX, boxY, radius * 2, radius * 2);
    context.strokeStyle = '#40ff5e';
    context.lineWidth = 1;
    context.strokeRect(boxX, boxY, radius * 2, radius * 2);
  }
  context.flush();
}
