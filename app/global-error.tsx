"use client";

// Replaces the root layout when it crashes, so it must render its own <html>
// and cannot rely on the app's CSS or providers.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#F6F3EC", color: "#1C1917" }}>
        <div role="alert" style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ maxWidth: 360, textAlign: "center" }}>
            <h1 style={{ fontSize: 28, margin: "0 0 12px" }}>SATAT couldn&apos;t load</h1>
            <p style={{ fontSize: 16, lineHeight: 1.5, color: "#57534E", margin: "0 0 28px" }}>
              Something went wrong while starting the app. Your saved data is safe.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ minHeight: 48, padding: "0 28px", borderRadius: 999, border: 0, background: "#C94A38", color: "#fff", fontSize: 16, fontWeight: 600, cursor: "pointer" }}
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
