import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// Preview picture shown when the site link is shared on WhatsApp, Facebook etc.
export const alt = "Mahalaxmi Services – Fire Safety Solutions, Ranchi";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const logo = await readFile(
  join(process.cwd(), "public/icons/logo-horizontal-white.png"),
  "base64",
);
const logoSrc = `data:image/png;base64,${logo}`;

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          color: "#fff",
          background: "linear-gradient(120deg,#0d0d0f 0%,#2a0d0b 55%,#5a0f0a 100%)",
        }}
      >
        <img src={logoSrc} alt="" width={696} height={192} />
        <div style={{ marginTop: 60, fontSize: 44, fontWeight: 700 }}>
          Fire Extinguisher Sales, Refilling &amp; AMC
        </div>
        <div style={{ marginTop: 16, fontSize: 32, color: "#ffb400" }}>
          Ranchi, Jharkhand · +91 9304126825
        </div>
      </div>
    ),
    size,
  );
}
