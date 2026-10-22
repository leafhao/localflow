// Derive platform icon representations from the selected brand master.
// Creative edits belong in the master asset; this script only resamples/packages it.
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const master = join(root, "assets/brand/localflow-icon.png");
const dir = join(root, "assets/LocalFlow.iconset");
const header = readFileSync(master);
if (
  header.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
  header.readUInt32BE(16) !== header.readUInt32BE(20)
)
  throw new Error("Brand master must be a square PNG");
mkdirSync(dir, { recursive: true });
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const output = join(
      dir,
      `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`,
    );
    execFileSync(
      "/usr/bin/sips",
      [
        "--resampleHeightWidth",
        String(size * scale),
        String(size * scale),
        master,
        "--out",
        output,
      ],
      { stdio: "pipe" },
    );
  }
}
execFileSync("/usr/bin/iconutil", [
  "-c",
  "icns",
  dir,
  "-o",
  join(root, "assets/icon.icns"),
]);
console.log(
  "Generated 16–1024px PNG representations and assets/icon.icns from the brand master.",
);
