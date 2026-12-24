import fs from "fs/promises";
import path from "path";
import { createRequire } from "module";
import { NextRequest } from "next/server";
import { ImageResponse } from "next/og";

export const runtime = "nodejs";

interface SharpLikeInstance {
  resize(w: number, h: number, opts?: { fit?: string; background?: { r: number; g: number; b: number; alpha: number } }): SharpLikeInstance;
  png(opts?: { compressionLevel?: number; palette?: boolean; quality?: number }): SharpLikeInstance;
  toBuffer(): Promise<Buffer>;
}
type SharpLike = (input: Buffer) => SharpLikeInstance;

let cachedLogoDataUrl: string | null = null;

async function getSmallLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const req = createRequire(import.meta.url);
    const mod = req("sharp") as SharpLike | { default?: SharpLike };
    const sharp = typeof mod === "function" ? mod : typeof mod?.default === "function" ? mod.default : null;
    if (!sharp) return null;

    const logoPath = path.join(process.cwd(), "public", "brand", "logo.png");
    const raw = await fs.readFile(logoPath);
    const small = await sharp(raw)
      .resize(180, 180, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png({ compressionLevel: 9, palette: true, quality: 85 })
      .toBuffer();

    cachedLogoDataUrl = `data:image/png;base64,${small.toString("base64")}`;
    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const locale = req.nextUrl.searchParams.get("locale") === "en" ? "en" : "ar";
  const logoDataUrl = await getSmallLogoDataUrl();

  const subtitle =
    locale === "en"
      ? "Enterprise Restaurant & Cafe POS & ERP Software"
      : "Restaurant, Cafe & Retail POS & ERP System (KSA & GCC)";

  const badges = [
    "Offline-First + LAN Sync",
    "ZATCA Phase 2 Ready",
    "Kitchen Display (KDS)",
    "Accounting & Inventory",
    "7-Day Free Trial",
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 68px",
          background: "linear-gradient(135deg, #070B1E 0%, #15143B 50%, #0A2540 100%)",
          color: "#FFFFFF",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top Row: Brand Pill + Domain */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "10px 22px",
              borderRadius: "999px",
              background: "rgba(56, 189, 248, 0.14)",
              border: "1px solid rgba(56, 189, 248, 0.35)",
              color: "#7DD3FC",
              fontSize: "20px",
              fontWeight: 700,
            }}
          >
            <span>ALL 16 MODULES UNLOCKED</span>
          </div>
          <div style={{ fontSize: "22px", color: "#CBD5E1", fontWeight: 600 }}>
            mr-smart.basmasoft.com
          </div>
        </div>

        {/* Center Row: Logo + Title */}
        <div style={{ display: "flex", alignItems: "center", gap: "44px", width: "100%" }}>
          {logoDataUrl ? (
            <div
              style={{
                width: "200px",
                height: "200px",
                borderRadius: "36px",
                background: "rgba(255, 255, 255, 0.05)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "14px",
                flexShrink: 0,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoDataUrl} width={172} height={172} alt="MISTER SMART" />
            </div>
          ) : (
            <div
              style={{
                width: "180px",
                height: "180px",
                borderRadius: "36px",
                background: "linear-gradient(135deg, #A21CAF 0%, #6D28D9 50%, #0284C7 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "72px",
                fontWeight: 800,
                flexShrink: 0,
              }}
            >
              MS
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "16px", flex: 1 }}>
            <div
              style={{
                fontSize: "64px",
                fontWeight: 900,
                letterSpacing: "-1px",
                lineHeight: 1.05,
                color: "#FFFFFF",
              }}
            >
              MISTER SMART
            </div>
            <div style={{ fontSize: "30px", fontWeight: 700, color: "#E0E7FF", lineHeight: 1.3 }}>
              {subtitle}
            </div>
            <div style={{ fontSize: "21px", color: "#94A3B8", lineHeight: 1.4 }}>
              Point of Sale • Accounting • Inventory • HR &amp; Payroll • WhatsApp • Delivery Apps
            </div>
          </div>
        </div>

        {/* Bottom Badges */}
        <div style={{ display: "flex", flexWrap: "nowrap", gap: "12px", width: "100%" }}>
          {badges.map((badge) => (
            <div
              key={badge}
              style={{
                padding: "9px 17px",
                borderRadius: "12px",
                background: "rgba(255, 255, 255, 0.08)",
                border: "1px solid rgba(255, 255, 255, 0.16)",
                color: "#E2E8F0",
                fontSize: "17px",
                fontWeight: 700,
              }}
            >
              {badge}
            </div>
          ))}
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    }
  );
}
