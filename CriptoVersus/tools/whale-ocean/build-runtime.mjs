import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const distDir = new URL("wwwroot/js/dist/whale-ocean/", root);
const versionedDistDir = new URL("wwwroot/js/dist/whale-ocean/v5/", root);
const spritesDir = new URL("wwwroot/games/whale-ocean/sprites/", root);
const versionedSpritesDir = new URL("wwwroot/games/whale-ocean/sprites-v5/", root);

await mkdir(versionedDistDir, { recursive: true });
await mkdir(versionedSpritesDir, { recursive: true });

const distEntries = await readdir(distDir, { withFileTypes: true });
for (const entry of distEntries) {
    if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
    const source = await readFile(new URL(entry.name, distDir), "utf8");
    const rewritten = source.replace(/(from\s+["'])\.\.\/futurebol\//g, "$1../../futurebol/");
    await writeFile(new URL(entry.name, versionedDistDir), rewritten, "utf8");
}

const spriteEntries = await readdir(spritesDir, { withFileTypes: true });
for (const entry of spriteEntries) {
    if (!entry.isFile()) continue;
    await copyFile(new URL(entry.name, spritesDir), new URL(entry.name, versionedSpritesDir));
}
