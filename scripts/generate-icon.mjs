// Small geometric app mark, generated locally without remote image assets.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const dir = "assets/LocalFlow.iconset";
mkdirSync(dir, { recursive: true });
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, bytes) {
  const name = Buffer.from(type),
    len = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  len.writeUInt32BE(bytes.length);
  crc.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
  return Buffer.concat([len, name, bytes, crc]);
}
function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size,
        cx = Math.max(0.17, Math.min(0.83, u)),
        cy = Math.max(0.17, Math.min(0.83, v)),
        inside = (u - cx) ** 2 + (v - cy) ** 2 < 0.15 ** 2;
      const letter =
        (u > 0.32 && u < 0.43 && v > 0.28 && v < 0.71) ||
        (u > 0.32 && u < 0.69 && v > 0.61 && v < 0.72);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = letter ? 248 : Math.round(165 - 63 * v);
      raw[o + 1] = letter ? 247 : Math.round(149 - 59 * v);
      raw[o + 2] = letter ? 255 : Math.round(252 - 38 * v);
      raw[o + 3] = inside ? 255 : 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
for (const size of [16, 32, 128, 256, 512])
  for (const scale of [1, 2])
    writeFileSync(
      `${dir}/icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`,
      png(size * scale),
    );
execFileSync("iconutil", ["-c", "icns", dir, "-o", "assets/icon.icns"]);
