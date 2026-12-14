import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { verifyPassword, setSessionCookie } from "@/lib/auth/session";
import { loginSchema } from "@/lib/validation/schemas";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  isCloudAdminConfigured,
  verifyCloudOwner,
} from "@/server/integrations/cloud-admin-client";
import { syncUnifiedOwnerAccount } from "@/server/auth/owner-account-sync";

function normalizePhoneCandidate(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith("+") ? "+" : "";
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 ? `${plus}${digits}` : "";
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`login:${ip}`, 15, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
    }

    const rawIdentifier = parsed.data.email.trim();
    const lowerIdentifier = rawIdentifier.toLowerCase();
    const phoneCandidate = normalizePhoneCandidate(rawIdentifier);

    // 1. Try local website user by email or phone
    let user = await prisma.user.findUnique({ where: { email: lowerIdentifier } });
    if (!user && phoneCandidate) {
      user = await prisma.user.findFirst({
        where: {
          isActive: true,
          OR: [{ phone: rawIdentifier }, { phone: phoneCandidate }],
        },
      });
    }

    if (user && user.isActive) {
      const valid = await verifyPassword(parsed.data.password, user.passwordHash);
      if (valid) {
        await setSessionCookie({
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        });

        return NextResponse.json({
          ok: true,
          user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
        });
      }
    }

    // 2. Fallback: verify unified restaurant owner credentials against Cloud Server
    //    (Allows owners who registered inside the Desktop POS to log in from phone/web!)
    if (isCloudAdminConfigured()) {
      try {
        const verified = await verifyCloudOwner(rawIdentifier, parsed.data.password);
        if (verified?.ok && verified.restaurant) {
          const refCookie = req.cookies.get("ms_ref")?.value || "";
          const syncedUser = await syncUnifiedOwnerAccount(verified.restaurant, {
            rawPasswordToSync: parsed.data.password,
            referralCookieCode: refCookie,
          });

          await setSessionCookie({
            userId: syncedUser.id,
            email: syncedUser.email,
            fullName: syncedUser.fullName,
            role: syncedUser.role,
          });

          return NextResponse.json({
            ok: true,
            unifiedFromPos: true,
            user: {
              id: syncedUser.id,
              email: syncedUser.email,
              fullName: syncedUser.fullName,
              role: syncedUser.role,
            },
          });
        }
      } catch {
        // invalid owner credentials or cloud unreachable — fall through to 401
      }
    }

    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  } catch {
    return NextResponse.json({ error: "Authentication failed" }, { status: 500 });
  }
}
