import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import {
  applyCloudSubscription,
  approveCloudRequest,
  CloudApiError,
  retryCloudSubscriptionWebhook,
} from "@/server/integrations/cloud-admin-client";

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
    console.error("[admin/licenses/subscription] AuditLog write skipped:", auditErr);
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const mode = String(body.mode || "subscription");
    const actor = session.email || session.fullName;

    if (mode === "retry_webhook") {
      const eventId = String(body.eventId || "").trim();
      if (!eventId) {
        return NextResponse.json({ error: "eventId_required" }, { status: 400 });
      }
      const res = await retryCloudSubscriptionWebhook(eventId);
      return NextResponse.json(res);
    }

    if (mode === "approve_request") {
      const requestId = String(body.requestId || "").trim();
      if (!requestId) {
        return NextResponse.json({ error: "requestId_required" }, { status: 400 });
      }
      const res = await approveCloudRequest(requestId, {
        plan: body.plan,
        status: body.status,
        durationDays: body.durationDays,
        licenseEndsAt: body.licenseEndsAt,
        allowedClients: body.allowedClients,
        services: body.services,
        extendFromCurrent: body.extendFromCurrent,
        amount: body.amount !== undefined && body.amount !== "" ? Number(body.amount) : undefined,
        currency: body.currency || "SAR",
        referralCode: body.referralCode,
        notes: body.notes,
        actor,
      });

      await safeAdminAuditLog(session, {
        action: "CLOUD_REQUEST_APPROVED",
        entityType: "CloudActivationRequest",
        entityId: requestId,
        details: `Plan: ${body.plan || "-"} | Amount: ${body.amount || 0} ${body.currency || "SAR"}`,
      });

      return NextResponse.json(res);
    }

    const restaurantId = String(body.restaurantId || "").trim();
    if (!restaurantId) {
      return NextResponse.json({ error: "restaurantId_required" }, { status: 400 });
    }

    const action = String(body.action || "activate") as
      | "activate"
      | "renew"
      | "upgrade"
      | "extra_devices"
      | "refund";

    const res = await applyCloudSubscription(restaurantId, {
      action,
      plan: body.plan,
      durationDays: body.durationDays !== undefined && body.durationDays !== "" ? Number(body.durationDays) : undefined,
      licenseEndsAt: body.licenseEndsAt,
      deviceLimit: body.deviceLimit !== undefined && body.deviceLimit !== "" ? Number(body.deviceLimit) : undefined,
      extraDevices: body.extraDevices !== undefined && body.extraDevices !== "" ? Number(body.extraDevices) : undefined,
      services: body.services,
      extendFromCurrent: body.extendFromCurrent,
      amount: body.amount !== undefined && body.amount !== "" ? Number(body.amount) : 0,
      currency: body.currency || "SAR",
      referralCode: body.referralCode,
      invoiceId: body.invoiceId,
      notes: body.notes,
      actor,
    });

    await safeAdminAuditLog(session, {
      action: `CLOUD_SUBSCRIPTION_${action.toUpperCase()}`,
      entityType: "CloudRestaurant",
      entityId: restaurantId,
      details: `Plan: ${body.plan || res.license.plan} | Amount: ${body.amount || 0} ${body.currency || "SAR"} | Ref: ${res.license.referralCode || "-"}`,
    });

    return NextResponse.json(res);
  } catch (err) {
    const status = err instanceof CloudApiError ? err.status : 400;
    const message = err instanceof Error ? err.message : "subscription_action_failed";
    return NextResponse.json({ error: message }, { status });
  }
}
