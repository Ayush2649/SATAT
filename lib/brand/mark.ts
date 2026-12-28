/**
 * The SATAT logo: one endless ribbon with Orbit's dot tucked beside it.
 * The header, app icons and link preview all draw from these shapes.
 * After changing them, run `node scripts/make-icons.mjs` and raise the ?v= number
 * in app/layout.tsx and public/manifest.json.
 */
export const MARK_WIDTH = 1344;
export const MARK_HEIGHT = 929;

export const MARK_RIBBON =
  "M547.6 539L349.7 539A17 17 0 0 1 337.6 510L744.8 102.8A351 351 0 1 1 809.7 650.3L772.7 627.7L793.7 606.7A275 275 0 0 0 1170 351A177 177 0 0 0 867.8 225.8L559.7 534A17 17 0 0 1 547.6 539ZM796.4 389L994.3 389A17 17 0 0 1 1006.4 418L599.2 825.2A351 351 0 1 1 534.3 277.7L571.3 300.3L550.3 321.3A275 275 0 0 0 174 577A177 177 0 0 0 476.2 702.2L784.3 394A17 17 0 0 1 796.4 389Z";

export const MARK_CORE =
  "M704.1 381.6L766.5 419.8L905.5 504.9A177 177 0 0 0 1170 351A281 281 0 0 1 794.7 615.7L639.9 546.4L577.5 508.2L438.5 423.1A177 177 0 0 0 174 577A281 281 0 0 1 549.3 312.3Z";

export const MARK_DOT = { cx: 809.3, cy: 784.7, r: 80 };

export interface MarkColours {
  ribbon: string;
  /** Left out, the core stays see-through, as in the one-colour notification badge. */
  core?: string;
  /** Left out at tiny sizes, where the dot only smudges. */
  dot?: string;
}

export const MARK_ON_LIGHT = { ribbon: "#191D1A", core: "#35805F", dot: "#E05A47" };
export const MARK_ON_DARK = { ribbon: "#F4F1EA", core: "#34A576", dot: "#E05A47" };

export function markShapes({ ribbon, core, dot }: MarkColours): string {
  return (
    (core ? `<path fill="${core}" d="${MARK_CORE}"/>` : "") +
    `<path fill="${ribbon}" d="${MARK_RIBBON}"/>` +
    (dot ? `<circle fill="${dot}" cx="${MARK_DOT.cx}" cy="${MARK_DOT.cy}" r="${MARK_DOT.r}"/>` : "")
  );
}

export function markSvg(colours: MarkColours): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${MARK_WIDTH}" height="${MARK_HEIGHT}" viewBox="0 0 ${MARK_WIDTH} ${MARK_HEIGHT}">${markShapes(colours)}</svg>`;
}
