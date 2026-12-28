// Draws every app icon from lib/brand/mark.ts. Run: node scripts/make-icons.mjs
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { MARK_HEIGHT, MARK_ON_DARK, MARK_ON_LIGHT, MARK_WIDTH, markShapes, markSvg } from "../lib/brand/mark.ts";

const DARK = "#0A0D0B";
const LIGHT = "#F6F3EC";
const noDot = ({ ribbon, core }) => ({ ribbon, core });

/** A square tile with the mark centred. `fill` is how much of the width the mark takes. */
function tile({ colours, background, fill, corner = 0 }) {
  const scale = (1024 * fill) / MARK_WIDTH;
  const x = (1024 - MARK_WIDTH * scale) / 2;
  const y = (1024 - MARK_HEIGHT * scale) / 2;
  const back = background ? `<rect width="1024" height="1024" rx="${corner}" fill="${background}"/>` : "";
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${back}<g transform="translate(${x} ${y}) scale(${scale})">${markShapes(colours)}</g></svg>`
  );
}

const png = (svg, size, solid) => {
  const image = sharp(svg, { density: 144 }).resize(size, size);
  return (solid ? image.flatten({ background: solid }) : image).png({ compressionLevel: 9 }).toBuffer();
};

const appIcon = tile({ colours: MARK_ON_DARK, background: DARK, fill: 0.77 });
const lightIcon = tile({ colours: MARK_ON_LIGHT, background: LIGHT, fill: 0.77 });
// Android may crop this one to a circle, so the mark stays inside the middle 80%.
const maskable = tile({ colours: MARK_ON_DARK, background: DARK, fill: 0.62 });
const tab = tile({ colours: noDot(MARK_ON_DARK), background: DARK, fill: 0.88, corner: 200 });
const badge = tile({ colours: { ribbon: "#FFFFFF", dot: "#FFFFFF" }, fill: 0.98 });

const files = {
  "satat-icon-512.png": await png(appIcon, 512, DARK),
  "satat-icon-192.png": await png(appIcon, 192, DARK),
  "satat-icon-light-512.png": await png(lightIcon, 512, LIGHT),
  "satat-icon-maskable-512.png": await png(maskable, 512, DARK),
  "apple-touch-icon.png": await png(appIcon, 180, DARK),
  "satat-favicon-96.png": await png(tab, 96),
  "satat-badge-96.png": await png(badge, 96),
};

// favicon.ico: three PNGs behind a small index.
const sizes = [16, 32, 48];
const pictures = await Promise.all(sizes.map((size) => png(tab, size)));
const index = Buffer.alloc(6 + 16 * sizes.length);
index.writeUInt16LE(1, 2);
index.writeUInt16LE(sizes.length, 4);
let offset = index.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  index.writeUInt8(size, at);
  index.writeUInt8(size, at + 1);
  index.writeUInt16LE(1, at + 4);
  index.writeUInt16LE(32, at + 6);
  index.writeUInt32LE(pictures[i].length, at + 8);
  index.writeUInt32LE(offset, at + 12);
  offset += pictures[i].length;
});
files["favicon.ico"] = Buffer.concat([index, ...pictures]);

for (const [name, data] of Object.entries(files)) writeFileSync(new URL(`../public/${name}`, import.meta.url), data);
writeFileSync(new URL("../branding-drafts/satat-loop-light.svg", import.meta.url), markSvg(MARK_ON_LIGHT) + "\n");
writeFileSync(new URL("../branding-drafts/satat-loop-dark.svg", import.meta.url), markSvg(MARK_ON_DARK) + "\n");
console.log(Object.entries(files).map(([name, data]) => `${name} ${data.length}`).join("\n"));
