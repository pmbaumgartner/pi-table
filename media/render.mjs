import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createCanvas, GifEncoder, GlobalFonts } from "@napi-rs/canvas";
import Anser from "anser";

for (const weight of ["Medium", "Bold"]) {
  const file = import.meta.resolve(`jetbrains-mono/fonts/webfonts/JetBrainsMonoNL-${weight}.woff2`);
  assert.ok(GlobalFonts.registerFromPath(fileURLToPath(file), weight));
}

// Render the styled cells returned by Rex. JetBrains Mono at 30px advances 18px per cell.
const cell = 18;
const line = 39;
const pad = 36;
const background = "#101521";

function render(lines) {
  const columns = Math.max(...lines.map(visibleWidth));
  const canvas = createCanvas(columns * cell + pad * 2, lines.length * line + pad * 2);
  const ctx = canvas.getContext("2d");
  ctx.lang = "en";
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [row, text] of lines.entries()) {
    const y = pad + row * line;
    let x = pad;
    for (const run of Anser.ansiToJson(text, { remove_empty: true })) {
      const width = visibleWidth(run.content) * cell;
      if (run.bg) {
        ctx.fillStyle = `rgb(${run.bg})`;
        ctx.fillRect(x, y, width, line);
      }
      ctx.font = run.decorations.includes("bold") ? "30px Bold" : "30px Medium";
      ctx.fillStyle = run.fg ? `rgb(${run.fg})` : "#e4eaf5";
      ctx.fillText(run.content, x, y + 30);
      if (run.decorations.includes("underline")) ctx.fillRect(x, y + 34, width, 2);
      x += width;
    }
  }
  return canvas;
}

export function still(lines) {
  return render(lines).toBuffer("image/png");
}

// GIF keeps the previous frame on screen. Encode only the rectangle that changed,
// especially for a single keystroke or a progress bar advancing a few cells.
function changes(before, after, width, height) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (before[i] === after[i]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  assert.ok(right >= left, "Expected a new screen for each animation frame");
  return { left, top, w: right - left + 1, h: bottom - top + 1 };
}

export function animation(frames) {
  let gif;
  let previous;
  for (const [lines, delay] of frames) {
    const canvas = render(lines);
    const { width, height } = canvas;
    gif ??= new GifEncoder(width, height, { quality: 5, repeat: 0 });
    assert.equal(width, gif.width);
    assert.equal(height, gif.height);
    const data = canvas.data();
    const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
    if (previous) {
      const { left, top, w, h } = changes(previous, pixels, width, height);
      const patch = canvas.getContext("2d").getImageData(left, top, w, h);
      gif.addFrame(new Uint8Array(patch.data.buffer), w, h, { left, top, delay });
    } else {
      gif.addFrame(data, width, height, { delay });
    }
    previous = pixels;
  }
  return gif.finish();
}
