import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_GOOGLE_AUTH_CONFIG, type GoogleAuthConfig } from "@/lib/google-auth-config";
import { encryptSecret } from "@/lib/crypto/secret-box";

const SETTING_KEY = "google_auth_config";

export async function GET() {
  let config: GoogleAuthConfig = DEFAULT_GOOGLE_AUTH_CONFIG;
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) config = { ...DEFAULT_GOOGLE_AUTH_CONFIG, ...JSON.parse(row.value) };
  } catch {
    // fallback
  }

  return NextResponse.json({
    config: {
      enabled: config.enabled,
      clientId: config.clientId,
      clientSecret: "",
    },
    hasClientSecret: Boolean(config.clientSecret || process.env.GOOGLE_CLIENT_SECRET),
  });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<GoogleAuthConfig>;
    const incomingSecret = String(body.clientSecret || "").trim();

    let existingSecret = "";
    if (!incomingSecret) {
      const existingRow = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
      if (existingRow) {
        const parsed = JSON.parse(existingRow.value) as Partial<GoogleAuthConfig>;
        existingSecret = parsed.clientSecret || "";
      }
    }

    const updated: GoogleAuthConfig = {
      enabled: Boolean(body.enabled),
      clientId: String(body.clientId || "").trim(),
      clientSecret: incomingSecret ? encryptSecret(incomingSecret) : existingSecret,
    };

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: SETTING_KEY, value: JSON.stringify(updated) },
    });

    await prisma.auditLog.create({
      data: {
        action: "GOOGLE_AUTH_CONFIG_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `enabled=${updated.enabled} by ${session.fullName}`,
      },
    });

    return NextResponse.json({
      ok: true,
      config: {
        enabled: updated.enabled,
        clientId: updated.clientId,
        clientSecret: "",
      },
      hasClientSecret: Boolean(updated.clientSecret || process.env.GOOGLE_CLIENT_SECRET),
    });
  } catch {
    return NextResponse.json({ error: "Failed to save Google Auth config" }, { status: 500 });
  }
}
