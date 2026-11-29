// Tiles several reference images into one grid image ("contact sheet") so a
// whole category fits into one image input (e.g. one ComfyUI Load Image node).
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_SIDE = 2048;
const GUTTER = 12;
const BG = { r: 255, g: 255, b: 255, alpha: 1 };

export function sheetLayout(n) {
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const cell = Math.min(768, Math.floor((MAX_SIDE - GUTTER * (cols + 1)) / cols));
  return { cols, rows, cell, width: cols * cell + GUTTER * (cols + 1), height: rows * cell + GUTTER * (rows + 1) };
}

/**
 * @param {string[]} files  absolute image paths
 * @param {string} outDir   where sheets are cached
 * @param {boolean} [dryRun]  only compute the output path (for prompt previews)
 * @returns {Promise<string>} path of the PNG sheet
 */
export async function makeContactSheet(files, outDir, dryRun = false) {
  const key = crypto.createHash('sha1').update(files.join('|')).digest('hex').slice(0, 16);
  const out = path.join(outDir, `sheet-${key}.png`);
  if (dryRun) return out;
  try {
    await fs.access(out);
    return out; // same images in the same order: reuse
  } catch {}
  await fs.mkdir(outDir, { recursive: true });

  const { cols, cell, width, height } = sheetLayout(files.length);
  const tiles = await Promise.all(
    files.map(async (f, i) => {
      const input = await sharp(f).rotate().resize(cell, cell, { fit: 'contain', background: BG }).png().toBuffer();
      const col = i % cols;
      const row = Math.floor(i / cols);
      return { input, left: GUTTER + col * (cell + GUTTER), top: GUTTER + row * (cell + GUTTER) };
    })
  );
  await sharp({ create: { width, height, channels: 4, background: BG } }).composite(tiles).png().toFile(out);
  return out;
}
