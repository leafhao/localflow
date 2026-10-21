import { build } from "esbuild";
for (const name of ["main", "preload", "cli", "mcp"])
  await build({
    entryPoints: [`src/desktop/${name}.ts`],
    outfile: `dist/desktop/${name}.cjs`,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    logLevel: "info",
  });
