import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getPublicSiteSettings } from "@/lib/site-settings";
import {
  buildSingleFileZipStoreLayout,
  createZipStoreRangeStream,
  getOrComputeFileCrcMeta,
  sanitizeReferralTag,
} from "@/lib/zip-store-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveLocalInstallerPath(downloadUrl: string): string | null {
  if (!downloadUrl || /^https?:\/\//i.test(downloadUrl)) return null;
  const cleanRel = downloadUrl.split("?")[0].replace(/^\/+/, "");
  const publicDir = path.resolve(process.cwd(), "public");
  const candidate = path.resolve(publicDir, cleanRel);
  if (!candidate.startsWith(publicDir + path.sep)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  const fallback = path.join(publicDir, "downloads", "MisterSmart-Setup.exe");
  if (fs.existsSync(fallback) && fs.statSync(fallback).isFile()) {
    return fallback;
  }
  return null;
}

async function resolveActiveReferralCode(rawCookie: string | undefined): Promise<string> {
  const clean = sanitizeReferralTag(rawCookie);
  if (!clean) return "";
  try {
    const found = await prisma.referralCode.findFirst({
      where: {
        OR: [{ code: clean }, { code: clean.toUpperCase() }],
        isActive: true,
        marketer: { status: "ACTIVE" },
      },
      select: { code: true },
    });
    return found ? sanitizeReferralTag(found.code) : "";
  } catch {
    return clean;
  }
}

function parseSingleRange(rangeHeader: string | null, totalSize: number): { start: number; end: number } | null {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  let start = startStr ? Number(startStr) : Math.max(0, totalSize - Number(endStr));
  let end = endStr && startStr ? Number(endStr) : totalSize - 1;

  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start < 0) start = 0;
  if (end >= totalSize) end = totalSize - 1;
  if (start > end || start >= totalSize) return null;
  return { start, end };
}

async function handleDownload(req: NextRequest, headOnly: boolean) {
  const { download } = await getPublicSiteSettings();
  if (!download.enabled) {
    return NextResponse.json({ error: "Downloads are currently disabled" }, { status: 503 });
  }

  // If admin configured an external CDN URL, redirect transparently
  if (download.downloadUrl && /^https?:\/\//i.test(download.downloadUrl)) {
    return NextResponse.redirect(download.downloadUrl, 302);
  }

  const installerPath = resolveLocalInstallerPath(download.downloadUrl || "/downloads/MisterSmart-Setup.exe");
  if (!installerPath) {
    return NextResponse.json({ error: "Installer binary not found on server" }, { status: 404 });
  }

  const refCode = await resolveActiveReferralCode(req.cookies.get("ms_ref")?.value);
  const innerExeName = refCode
    ? `MisterSmart-Setup-REF_${refCode}.exe`
    : "MisterSmart-Setup.exe";

  const safeVersion = String(download.version || "latest")
    .trim()
    .replace(/[^0-9A-Za-z._-]/g, "");
  const zipDownloadName = safeVersion
    ? `MisterSmart-Setup-v${safeVersion}.zip`
    : "MisterSmart-Setup.zip";

  const meta = await getOrComputeFileCrcMeta(installerPath);
  const layout = buildSingleFileZipStoreLayout(innerExeName, meta);

  const rangeHeader = req.headers.get("range");
  const parsedRange = parseSingleRange(rangeHeader, layout.totalSize);

  if (rangeHeader && !parsedRange) {
    return new NextResponse(null, {
      status: 416,
      headers: {
        "Content-Range": `bytes */${layout.totalSize}`,
        "Accept-Ranges": "bytes",
      },
    });
  }

  const start = parsedRange ? parsedRange.start : 0;
  const end = parsedRange ? parsedRange.end : layout.totalSize - 1;
  const contentLength = end - start + 1;

  const headers: Record<string, string> = {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${zipDownloadName}"`,
    "Content-Length": String(contentLength),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "X-Accel-Buffering": "no",
  };

  if (parsedRange) {
    headers["Content-Range"] = `bytes ${start}-${end}/${layout.totalSize}`;
  }

  if (headOnly) {
    return new NextResponse(null, {
      status: parsedRange ? 206 : 200,
      headers,
    });
  }

  const stream = createZipStoreRangeStream(installerPath, layout, start, end);
  return new NextResponse(stream, {
    status: parsedRange ? 206 : 200,
    headers,
  });
}

export async function GET(req: NextRequest) {
  return handleDownload(req, false);
}

export async function HEAD(req: NextRequest) {
  return handleDownload(req, true);
}
