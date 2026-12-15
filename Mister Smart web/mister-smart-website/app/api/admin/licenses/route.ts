import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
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
    const [overview, eventsRes] = await Promise.all([
      getCloudAdminOverview(),
      getCloudSubscriptionEvents().catch(() => ({ ok: false, events: [] })),
    ]);

    return NextResponse.json({
      configured: true,
      serverTime: overview.serverTime,
      licenses: overview.licenses || [],
      requests: overview.requests || [],
      events: eventsRes.events || [],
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
