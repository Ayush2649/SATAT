import { MARK_CORE, MARK_DOT, MARK_HEIGHT, MARK_RIBBON, MARK_WIDTH } from "@/lib/brand/mark";
import { OPENING_CORE, OPENING_LEFT, OPENING_RIGHT } from "@/lib/brand/openingPaths";
import { OPENING_ID } from "@/lib/opening";
import { OPENING_SCRIPT } from "@/lib/openingScript";
import "@/styles/opening.css";

// The ribbon is two closed shapes, one after the other.
const [RIGHT_HALF, LEFT_HALF] = MARK_RIBBON.split("Z").map((half) => `${half}Z`);

const PENS = { right: OPENING_RIGHT, left: OPENING_LEFT, core: OPENING_CORE };

/** The logo opening, over the app while it loads. Hidden unless its script says to play. */
export default function Opening() {
  return (
    <>
      <div id={OPENING_ID} className="opening" aria-hidden="true" suppressHydrationWarning>
        <div className="opening-bg" />
        <div className="opening-place">
          <svg className="opening-mark" viewBox={`0 0 ${MARK_WIDTH} ${MARK_HEIGHT}`}>
            <defs>
              {Object.entries(PENS).map(([name, { d, length }]) => (
                <mask key={name} id={`opening-mask-${name}`} maskUnits="userSpaceOnUse" x="-60" y="-60" width="1464" height="1048">
                  <path
                    className={`opening-pen opening-pen-${name}`}
                    d={d}
                    strokeDasharray={`${length} ${length + 400}`}
                  />
                </mask>
              ))}
            </defs>
            <g mask="url(#opening-mask-core)"><path className="satat-mark-core" d={MARK_CORE} /></g>
            <g mask="url(#opening-mask-left)"><path className="satat-mark-ribbon" d={LEFT_HALF} /></g>
            <circle className="satat-mark-dot opening-dot-under" r={MARK_DOT.r} />
            <g mask="url(#opening-mask-right)"><path className="satat-mark-ribbon" d={RIGHT_HALF} /></g>
            <g className="opening-pop"><circle className="satat-mark-dot opening-dot-over" r={MARK_DOT.r} /></g>
          </svg>
        </div>
        <div className="opening-word">SATAT</div>
      </div>
      <script dangerouslySetInnerHTML={{ __html: OPENING_SCRIPT }} />
    </>
  );
}
