// Génère les icônes PWA à partir du logo : node scripts/generate-icons.mjs
import sharp from "sharp";
import { readFile } from "node:fs/promises";

const logo = await readFile("public/icons/logo.svg", "utf8");
const inner = logo.replace(/<svg[^>]*>|<\/svg>/g, "");

function tile(size, padding, background) {
  const scale = (size - padding * 2) / 64;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${background ? `<rect width="${size}" height="${size}" rx="${background.radius}" fill="#1c1b26"/>` : ""}
    <g transform="translate(${padding} ${padding}) scale(${scale})">${inner}</g></svg>`);
}

const jobs = [
  ["icon-192.png", tile(192, 28, { radius: 42 })],
  ["icon-512.png", tile(512, 72, { radius: 112 })],
  ["icon-maskable-512.png", tile(512, 120, { radius: 0 })],
  ["apple-touch-icon.png", tile(180, 26, { radius: 0 })],
  ["favicon-32.png", tile(32, 2, null)],
];
for (const [name, svg] of jobs) await sharp(svg).png().toFile(`public/icons/${name}`);

// Badge Android : silhouette monochrome sur fond transparent.
const badge = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 64 64">
  <circle cx="22" cy="21" r="11" fill="#fff"/><circle cx="44" cy="17" r="7" fill="#fff"/><circle cx="38" cy="41" r="16" fill="#fff"/></svg>`);
await sharp(badge).png().toFile("public/icons/badge-96.png");
console.log("Icônes générées dans public/icons");
