import { NextRequest, NextResponse } from "next/server";
import { getSeoConfig } from "@/lib/seo-server";
import { isValidGoogleVerificationFileName } from "@/lib/seo-config";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const file = String(req.nextUrl.searchParams.get("file") || "").trim();
  if (!file || !isValidGoogleVerificationFileName(file)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const config = await getSeoConfig();
  if (
    !config.enabled ||
    !config.verificationFileName ||
    !config.verificationFileContent ||
    config.verificationFileName.toLowerCase() !== file.toLowerCase()
  ) {
    return new NextResponse("Not Found", { status: 404 });
  }

  return new NextResponse(config.verificationFileContent, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
