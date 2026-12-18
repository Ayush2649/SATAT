import { ImageResponse } from "next/og";

// The preview card shown when a SATAT link is shared (WhatsApp, iMessage, X, Slack).
// Edge runtime: the Node build of the image renderer cannot find its font on Windows.
export const runtime = "edge";
export const alt = "SATAT: meals, training and your day in one calm place";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#1C1917";
const GREEN = "#2D6A4F";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#F6F3EC",
          color: INK,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ width: 28, height: 28, borderRadius: 999, background: GREEN }} />
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: 10 }}>SATAT</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, maxWidth: 940 }}>
            Meals, training and your day in one calm place.
          </div>
          <div style={{ fontSize: 34, color: "#57534E", maxWidth: 900 }}>
            Log a meal with a photo or your voice. Track workouts. Plan the day.
          </div>
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          {["Fuel", "Train", "Plan", "Orbit"].map((label) => (
            <div
              key={label}
              style={{
                display: "flex",
                padding: "14px 30px",
                borderRadius: 999,
                fontSize: 28,
                fontWeight: 700,
                background: label === "Orbit" ? GREEN : "#EFECE4",
                color: label === "Orbit" ? "#FCFBF9" : INK,
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>
    ),
    size
  );
}
