import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { getSubAffiliateRenewalRate } from "@/lib/commissions-config";
import { getMarketerTiersConfig } from "@/lib/sub-affiliate";
import {
  CloudApiError,
  createCloudPairingCode,
  createCloudRestaurant,
  deleteCloudRequest,
  deleteCloudRestaurant,
  getCloudAdminOverview,
  getCloudSubscriptionEvents,
  isCloudAdminConfigured,
  patchCloudRestaurant,
  removeCloudDevice,
  transferCloudHub,
} from "@/server/integrations/cloud-admin-client";

async function requireAdmin() {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return null;
  }
  return session;
}

async function safeAdminAuditLog(
  session: { userId: string; fullName?: string | null; email?: string | null },
  entry: { action: string; entityType: string; entityId: string; details?: string }
) {
  try {
    const actorId = session.userId && session.userId !== "admin-owner" ? session.userId : undefined;
    const actorLabel = session.fullName || session.email || "admin";
    await prisma.auditLog.create({
      data: {
        ...(actorId ? { actorId } : {}),
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        details: entry.details ? `${entry.details} (by ${actorLabel})` : `by ${actorLabel}`,
      },
    });
  } catch (auditErr) {
    console.error("[admin/licenses] AuditLog write skipped:", auditErr);
  }
}

export async function GET() {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isCloudAdminConfigured()) {
    return NextResponse.json({
      configured: false,
      serverTime: Date.now(),
      licenses: [],
      requests: [],
      events: [],
    });
  }

  try {
    const [overview, eventsRes, tiersConfig, allMarketers] = await Promise.all([
      getCloudAdminOverview(),
      getCloudSubscriptionEvents().catch(() => ({ ok: false, events: [] })),
      getMarketerTiersConfig(),
      prisma.marketerProfile
        .findMany({
          include: {
            user: { select: { fullName: true } },
            referralCodes: { select: { code: true, isActive: true } },
            _count: {
              select: {
                conversions: { where: { status: "CONFIRMED" } },
              },
            },
          },
        })
        .catch(() => []),
    ]);

    const subCfg = tiersConfig.subAffiliate;
    const sponsorQualifiedCounts = new Map<string, number>();
    const marketerById = new Map<
      string,
      { id: string; fullName: string; status: string; referredByMarketerId: string | null }
    >();

    for (const m of allMarketers) {
      marketerById.set(m.id, {
        id: m.id,
        fullName: m.user.fullName,
        status: m.status,
        referredByMarketerId: m.referredByMarketerId,
      });
      if (m.referredByMarketerId && m.status === "ACTIVE") {
        const qualified = !subCfg.requireSubConversion || m._count.conversions > 0;
        if (qualified) {
          sponsorQualifiedCounts.set(
            m.referredByMarketerId,
            (sponsorQualifiedCounts.get(m.referredByMarketerId) || 0) + 1
          );
        }
      }
    }

    const marketersByCode: Record<
      string,
      {
        code: string;
        fullName: string;
        status: string;
        sponsorName: string | null;
        sponsorStatus: string | null;
        sponsorQualifiedCount: number;
        sponsorMinRequired: number;
        sponsorEligible: boolean;
        sponsorRate: number;
        sponsorRenewalRate: number;
        sponsorApplyOnRenewals: boolean;
        sponsorCalculationBase: "SALE_AMOUNT" | "SUB_COMMISSION";
      }
    > = {};

    for (const m of allMarketers) {
      const sponsor = m.referredByMarketerId ? marketerById.get(m.referredByMarketerId) || null : null;
      const sponsorQualifiedCount = sponsor ? sponsorQualifiedCounts.get(sponsor.id) || 0 : 0;
      const sponsorEligible = Boolean(
        subCfg.enabled &&
          sponsor &&
          sponsor.status === "ACTIVE" &&
          sponsorQualifiedCount >= subCfg.minActiveMarketers
      );

      for (const rc of m.referralCodes) {
        marketersByCode[rc.code.toUpperCase()] = {
          code: rc.code,
          fullName: m.user.fullName,
          status: m.status,
          sponsorName: sponsor?.fullName || null,
          sponsorStatus: sponsor?.status || null,
          sponsorQualifiedCount,
          sponsorMinRequired: subCfg.minActiveMarketers,
          sponsorEligible,
          sponsorRate: subCfg.commissionRate,
          sponsorRenewalRate: getSubAffiliateRenewalRate(subCfg),
          sponsorApplyOnRenewals: subCfg.applyOnRenewals,
          sponsorCalculationBase: subCfg.calculationBase,
        };
      }
    }

    return NextResponse.json({
      configured: true,
      serverTime: overview.serverTime,
      licenses: overview.licenses || [],
      requests: overview.requests || [],
      events: eventsRes.events || [],
      marketersByCode,
    });
  } catch (err) {
    const status = err instanceof CloudApiError ? err.status : 502;
    const message = err instanceof Error ? err.message : "cloud_error";
    return NextResponse.json({ configured: true, error: message }, { status });
  }
}

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const created = await createCloudRestaurant({
      ...body,
      actor: session.email || session.fullName,
    });

    await safeAdminAuditLog(session, {
      action: "CLOUD_LICENSE_CREATED",
      entityType: "CloudRestaurant",
      entityId: created.restaurantId,
      details: `${created.license.restaurantName} | Plan: ${created.license.plan} | Hub: ${created.license.hubDeviceId || "-"}`,
    });

    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (err) {
    const status = err instanceof CloudApiError ? err.status : 400;
    const message = err instanceof Error ? err.message : "create_failed";
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const restaurantId = String(body.restaurantId || body.id || "").trim();
    if (!restaurantId) {
      return NextResponse.json({ error: "restaurantId_required" }, { status: 400 });
    }

    if (body.action === "create_pairing_code") {
      const label = String(body.label || "Admin Relink").trim().slice(0, 100);
      const res = await createCloudPairingCode(restaurantId, label);
      await safeAdminAuditLog(session, {
        action: "CLOUD_PAIRING_CODE_CREATED",
        entityType: "CloudRestaurant",
        entityId: restaurantId,
        details: `Label: ${label}`,
      });
      return NextResponse.json(res, { status: 201 });
    }

    if (body.action === "transfer_hub") {
      const newHubDeviceId = String(body.newHubDeviceId || "").trim();
      if (!newHubDeviceId) {
        return NextResponse.json({ error: "new_hub_device_required" }, { status: 400 });
      }
      const res = await transferCloudHub(restaurantId, newHubDeviceId);
      await safeAdminAuditLog(session, {
        action: "CLOUD_HUB_TRANSFERRED",
        entityType: "CloudRestaurant",
        entityId: restaurantId,
        details: `New Hub Device ID: ${newHubDeviceId}`,
      });
      return NextResponse.json(res);
    }

    const patchPayload = { ...body };
    delete patchPayload.restaurantId;
    delete patchPayload.id;
    delete patchPayload.action;

    const updated = await patchCloudRestaurant(restaurantId, patchPayload);
    await safeAdminAuditLog(session, {
      action: "CLOUD_LICENSE_UPDATED",
      entityType: "CloudRestaurant",
      entityId: restaurantId,
      details: `Fields: ${Object.keys(patchPayload).join(", ")}`,
    });

    return NextResponse.json({ ok: true, ...updated });
  } catch (err) {
    const status = err instanceof CloudApiError ? err.status : 400;
    const message = err instanceof Error ? err.message : "update_failed";
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const requestId = searchParams.get("requestId");
    const restaurantId = searchParams.get("restaurantId");
    const deviceId = searchParams.get("deviceId");

    if (requestId) {
      const res = await deleteCloudRequest(requestId);
      await safeAdminAuditLog(session, {
        action: "CLOUD_REQUEST_DELETED",
        entityType: "CloudActivationRequest",
        entityId: requestId,
      });
      return NextResponse.json(res);
    }

    if (restaurantId && deviceId) {
      const res = await removeCloudDevice(restaurantId, deviceId);
      await safeAdminAuditLog(session, {
        action: "CLOUD_DEVICE_REMOVED",
        entityType: "CloudRestaurant",
        entityId: restaurantId,
        details: `Removed device: ${deviceId}`,
      });
      return NextResponse.json(res);
    }

    if (restaurantId) {
      const res = await deleteCloudRestaurant(restaurantId);
      await safeAdminAuditLog(session, {
        action: "CLOUD_LICENSE_DELETED",
        entityType: "CloudRestaurant",
        entityId: restaurantId,
      });
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: "missing_target_id" }, { status: 400 });
  } catch (err) {
    const status = err instanceof CloudApiError ? err.status : 400;
    const message = err instanceof Error ? err.message : "delete_failed";
    return NextResponse.json({ error: message }, { status });
  }
}
