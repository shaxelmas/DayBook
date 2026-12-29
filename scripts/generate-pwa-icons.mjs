import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

// Minimal PNG encoder (RGBA) using Node built-in zlib
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crc.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crc]);
}

function encodePNG(width, height, pixels) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    pixels.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundedRect(x, y, rx, ry, rw, rh, rad) {
  if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
  const cx = Math.min(Math.max(x, rx + rad), rx + rw - rad);
  const cy = Math.min(Math.max(y, ry + rad), ry + rh - rad);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rad * rad;
}

function blendPixel(pixels, width, x, y, r, g, b, a = 255) {
  const idx = (y * width + x) * 4;
  if (a >= 255) {
    pixels[idx] = r;
    pixels[idx + 1] = g;
    pixels[idx + 2] = b;
    pixels[idx + 3] = 255;
    return;
  }
  const alpha = a / 255;
  pixels[idx] = Math.round(r * alpha + pixels[idx] * (1 - alpha));
  pixels[idx + 1] = Math.round(g * alpha + pixels[idx + 1] * (1 - alpha));
  pixels[idx + 2] = Math.round(b * alpha + pixels[idx + 2] * (1 - alpha));
  pixels[idx + 3] = 255;
}

function generateIcon(size, maskable = false) {
  const pixels = Buffer.alloc(size * size * 4);
  const s = size / 512;
  const contentScale = maskable ? 0.72 : 1; // Safe zone margin (~14% each side) for maskable icons
  const offset = (size * (1 - contentScale)) / 2;

  const toLocal = (px, py) => ({
    x: (px - offset) / (s * contentScale),
    y: (py - offset) / (s * contentScale),
  });

  const bgR = 30, bgG = 58, bgB = 95; // #1E3A5F
  const pageR = 248, pageG = 249, pageB = 251; // #F8F9FB
  const spineR = 219, spineG = 228, spineB = 238; // #DBE4EE
  const line1R = 30, line1G = 58, line1B = 95;
  const line2R = 100, line2G = 116, line2B = 139;
  const line3R = 148, line3G = 163, line3B = 184;
  const dotR = 217, dotG = 119, dotB = 6; // #D97706

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (maskable) {
        blendPixel(pixels, size, x, y, bgR, bgG, bgB, 255);
      } else {
        const outer = inRoundedRect(x / s, y / s, 0, 0, 512, 512, 112);
        if (!outer) continue;
        blendPixel(pixels, size, x, y, bgR, bgG, bgB, 255);
      }

      const { x: lx, y: ly } = toLocal(x, y);
      // Notebook body
      if (inRoundedRect(lx, ly, 128, 108, 256, 296, 28)) {
        blendPixel(pixels, size, x, y, pageR, pageG, pageB, 255);
        // Spine
        if (inRoundedRect(lx, ly, 128, 108, 52, 296, 16)) {
          blendPixel(pixels, size, x, y, spineR, spineG, spineB, 255);
        }
        // Horizontal task lines
        if (inRoundedRect(lx, ly, 204, 182, 144, 20, 10)) {
          blendPixel(pixels, size, x, y, line1R, line1G, line1B, 255);
        }
        if (inRoundedRect(lx, ly, 204, 246, 124, 18, 9)) {
          blendPixel(pixels, size, x, y, line2R, line2G, line2B, 255);
        }
        if (inRoundedRect(lx, ly, 204, 310, 96, 18, 9)) {
          blendPixel(pixels, size, x, y, line3R, line3G, line3B, 255);
        }
        // Reminder dot
        const dx = lx - 348;
        const dy = ly - 144;
        if (dx * dx + dy * dy <= 18 * 18) {
          blendPixel(pixels, size, x, y, dotR, dotG, dotB, 255);
        }
      }
    }
  }
  return encodePNG(size, size, pixels);
}

const outDir = path.resolve('public');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), generateIcon(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), generateIcon(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), generateIcon(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), generateIcon(180, true));
console.log('Generated PWA PNG icons in public/.');
