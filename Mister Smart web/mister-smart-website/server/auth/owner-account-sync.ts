import crypto from "crypto";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/auth/session";
import {
  patchCloudRestaurant,
  type CloudLicense,
} from "@/server/integrations/cloud-admin-client";

export async function validateActiveReferralCode(rawCode?: string | null): Promise<string> {
  const clean = String(rawCode || "").trim();
  if (clean.length < 2) return "";
  try {
    const found = await prisma.referralCode.findFirst({
      where: {
        OR: [{ code: clean }, { code: clean.toUpperCase() }, { code: clean.toLowerCase() }],
        isActive: true,
        marketer: { status: "ACTIVE" },
      },
      select: { code: true },
    });
    return found ? found.code : "";
  } catch {
    return "";
  }
}

/**
 * Finds or creates a unified website User + CustomerProfile bound to a Cloud Server restaurant.
 * Guarantees 1 Owner Account = 1 Restaurant across Desktop POS and Website.
 */
export async function syncUnifiedOwnerAccount(
  restaurant: CloudLicense,
  options: { rawPasswordToSync?: string; referralCookieCode?: string } = {}
) {
  const cleanEmail = (restaurant.ownerEmail || "").trim().toLowerCase();
  const cleanPhone = (restaurant.ownerPhone || restaurant.phone || "").trim();
  const displayName =
    (restaurant.adminFullName || restaurant.restaurantName || "صاحب مطعم").trim().slice(0, 120);

  let user = null;

  // 1. Lookup by linked CustomerProfile (restaurantId or hubDeviceId)
  const linkedProfile = await prisma.customerProfile.findFirst({
    where: {
      OR: [
        { restaurantId: restaurant.id },
        ...(restaurant.hubDeviceId ? [{ hubDeviceId: restaurant.hubDeviceId }] : []),
      ],
    },
    include: { user: true },
  });
  if (linkedProfile?.user && linkedProfile.user.isActive) {
    user = linkedProfile.user;
  }

  // 2. Lookup by webUserId stored on Cloud Server
  if (!user && restaurant.webUserId) {
    const byId = await prisma.user.findUnique({ where: { id: restaurant.webUserId } });
    if (byId && byId.isActive) user = byId;
  }

  // 3. Lookup by owner email
  if (!user && cleanEmail) {
    const byEmail = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (byEmail && byEmail.isActive) user = byEmail;
  }

  // 4. Lookup by owner phone (only CUSTOMER role to avoid colliding with staff/admin accounts)
  if (!user && cleanPhone) {
    const byPhone = await prisma.user.findFirst({
      where: { phone: cleanPhone, isActive: true, role: "CUSTOMER" },
    });
    if (byPhone) user = byPhone;
  }

  // 5. Create unified CUSTOMER account if first time visiting website
  if (!user) {
    const syntheticEmail =
      cleanEmail || `owner-${restaurant.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 14)}@pos.mr-smart.local`;
    const pwdHash = await hashPassword(
      options.rawPasswordToSync || crypto.randomBytes(24).toString("base64url")
    );
    user = await prisma.user.create({
      data: {
        email: syntheticEmail,
        phone: cleanPhone || null,
        fullName: displayName,
        passwordHash: pwdHash,
        role: "CUSTOMER",
        isActive: true,
      },
    });
  } else {
    const updates: { phone?: string; fullName?: string; passwordHash?: string } = {};
    if (cleanPhone && !user.phone) updates.phone = cleanPhone;
    if (options.rawPasswordToSync) {
      updates.passwordHash = await hashPassword(options.rawPasswordToSync);
    }
    if (Object.keys(updates).length) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: updates,
      });
    }
  }

  // Ensure CustomerProfile links directly to restaurantId & hubDeviceId
  await prisma.customerProfile.upsert({
    where: { userId: user.id },
    update: {
      company: restaurant.restaurantName || undefined,
      restaurantId: restaurant.id,
      hubDeviceId: restaurant.hubDeviceId || undefined,
    },
    create: {
      userId: user.id,
      company: restaurant.restaurantName || undefined,
      restaurantId: restaurant.id,
      hubDeviceId: restaurant.hubDeviceId || undefined,
    },
  });

  // Back-link webUserId (and valid referralCookie if unattributed) on Cloud Server
  const cloudPatch: Record<string, unknown> = {};
  if (restaurant.webUserId !== user.id) {
    cloudPatch.webUserId = user.id;
  }
  if (!restaurant.referralCode && options.referralCookieCode) {
    const validRef = await validateActiveReferralCode(options.referralCookieCode);
    if (validRef) {
      cloudPatch.referralCode = validRef;
    }
  }
  if (Object.keys(cloudPatch).length) {
    patchCloudRestaurant(restaurant.id, cloudPatch).catch(() => {});
  }

  return user;
}
