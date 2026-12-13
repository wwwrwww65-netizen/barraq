import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";

const ALLOWED_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const target = String(formData.get("target") || "logo");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No image file provided" }, { status: 400 });
    }

    const ext = ALLOWED_TYPES[file.type];
    if (!ext) {
      return NextResponse.json(
        { error: "Unsupported image type. Allowed: PNG, JPG, WEBP, ICO." },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Image size must be 4 MB or less." }, { status: 400 });
    }

    const safeTarget = ["logo", "favicon", "ogImage"].includes(target) ? target : "logo";
    const buffer = Buffer.from(await file.arrayBuffer());
    const fileName = `${safeTarget}-${Date.now()}.${ext}`;

    try {
      const brandDir = path.join(process.cwd(), "public", "brand");
      await fs.mkdir(brandDir, { recursive: true });
      await fs.writeFile(path.join(brandDir, fileName), buffer);

      if (safeTarget === "favicon" && ext === "png") {
        await fs.writeFile(path.join(process.cwd(), "app", "icon.png"), buffer);
      }

      return NextResponse.json({ ok: true, url: `/brand/${fileName}` });
    } catch {
      // Serverless read-only filesystem fallback: return base64 data URI
      const dataUrl = `data:${file.type};base64,${buffer.toString("base64")}`;
      return NextResponse.json({ ok: true, url: dataUrl });
    }
  } catch {
    return NextResponse.json({ error: "Failed to upload brand image" }, { status: 500 });
  }
}
