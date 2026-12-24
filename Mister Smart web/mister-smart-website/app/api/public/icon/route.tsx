import fs from "fs/promises";
import path from "path";
import { createRequire } from "module";
import { NextRequest, NextResponse } from "next/server";
import { ImageResponse } from "next/og";

export const runtime = "nodejs";

const ALLOWED_SIZES = new Set([16, 32, 48, 64, 96, 128, 180, 192, 512]);
const iconCache = new Map<string, Uint8Array>();

interface SharpLikeInstance {
  resize(w: number, h: number, opts?: { fit?: string; background?: { r: number; g: number; b: number; alpha: number } }): SharpLikeInstance;
  png(opts?: { compressionLevel?: number; palette?: boolean; quality?: number }): SharpLikeInstance;
  toBuffer(): Promise<Buffer>;
}
type SharpLike = (input: Buffer) => SharpLikeInstance;

let cachedSharpLoader: SharpLike | null | undefined;

function tryLoadSharp(): SharpLike | null {
  if (cachedSharpLoader !== undefined) return cachedSharpLoader;
  try {
    const req = createRequire(import.meta.url);
    const mod = req("sharp") as SharpLike | { default?: SharpLike };
    const fn = typeof mod === "function" ? mod : typeof mod?.default === "function" ? mod.default : null;
    cachedSharpLoader = fn;
    return fn;
  } catch {
    cachedSharpLoader = null;
    return null;
  }
}

export async function GET(req: NextRequest) {
  const defaultSize = req.nextUrl.pathname.includes("apple-touch-icon") ? "180" : "32";
  const rawSize = Number(req.nextUrl.searchParams.get("size") || defaultSize);
  const size = ALLOWED_SIZES.has(rawSize) ? rawSize : 32;

  try {
    const logoPath = path.join(process.cwd(), "public", "brand", "logo.png");
    const stat = await fs.stat(logoPath);
    const cacheKey = `${size}:${stat.mtimeMs}`;
    const cached = iconCache.get(cacheKey);
    if (cached) {
      return new NextResponse(Buffer.from(cached), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }

    const sharp = tryLoadSharp();
    if (sharp) {
      const source = await fs.readFile(logoPath);
      const resized = await sharp(source)
        .resize(size, size, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png({ compressionLevel: 9, palette: true, quality: 85 })
        .toBuffer();

      if (iconCache.size > 32) iconCache.clear();
      iconCache.set(cacheKey, new Uint8Array(resized));

      return new NextResponse(new Uint8Array(resized), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
  } catch {
    // Fall through to clean vector fallback icon
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: Math.round(size * 0.22),
          background: "linear-gradient(135deg, #0B1026 0%, #4C1D95 55%, #0284C7 100%)",
          color: "#FFFFFF",
          fontSize: Math.round(size * 0.44),
          fontWeight: 800,
          fontFamily: "sans-serif",
        }}
      >
        MS
      </div>
    ),
    {
      width: size,
      height: size,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    }
  );
}
