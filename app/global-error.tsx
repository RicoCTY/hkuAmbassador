"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#f4f6f5", color: "#17211c", fontFamily: "sans-serif", padding: 32 }}>
        <h1>The campus guide hit a problem.</h1>
        <button type="button" onClick={() => reset()}>
          Try again
        </button>
      </body>
    </html>
  );
}
