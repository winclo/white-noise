// ============================================================
// png-luminance — 零依赖 PNG 解码 → 灰度统计（R6 SKY 门用）
// 支持 CDP screenshot 输出的 8-bit RGB/RGBA/灰度、非隔行 PNG。
// ============================================================
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export function decodePng(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png');
  let pos = 8, w = 0, h = 0, bitDepth = 8, colorType = 6;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
      if (bitDepth !== 8 || data[12] !== 0) throw new Error(`unsupported png: depth=${bitDepth} interlace=${data[12]}`);
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (!ch) throw new Error(`unsupported colorType ${colorType}`);
  const stride = w * ch;
  // 反滤波
  const img = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const prev = y > 0 ? img.subarray((y - 1) * stride, y * stride) : null;
    const cur = img.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0;
      const b = prev ? prev[x] : 0;
      const c = (x >= ch && prev) ? prev[x - ch] : 0;
      let v = row[x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc) ? b : c;
      }
      cur[x] = v & 0xff;
    }
  }
  // 灰度访问器（Rec.601 亮度）
  const lum = (x, y) => {
    const o = y * stride + x * ch;
    if (ch === 1 || ch === 2) return img[o];
    return (img[o] * 299 + img[o + 1] * 587 + img[o + 2] * 114) / 1000;
  };
  return { w, h, ch, lum, img };
}

// 区域暗块检测：region 内 luminance < darkT 的像素占比
export function darkRatio(png, x0f, y0f, x1f, y1f, darkT = 30) {
  const x0 = Math.floor(png.w * x0f), x1 = Math.ceil(png.w * x1f);
  const y0 = Math.floor(png.h * y0f), y1 = Math.ceil(png.h * y1f);
  let dark = 0, n = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      n++;
      if (png.lum(x, y) < darkT) dark++;
    }
  }
  return dark / Math.max(1, n);
}
