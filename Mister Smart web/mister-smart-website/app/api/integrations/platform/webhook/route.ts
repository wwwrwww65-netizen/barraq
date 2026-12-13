import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_TIERS_CONFIG, type MarketerTiersConfig } from "@/lib/commissions-config";

const webhookSchema = z.object({
  event_id: z.string().min(4).max(120),
  event_type: z.enum(["subscription.activated", "subscription.cancelled", "subscription.refunded"]),
  referral_code: z.string().min(2).max(64).optional(),
  subscription_id: z.string().min(2).max(120),
  amount: z.number().nonnegative(),
  currency: z.string().min(3).max(10).default("SAR"),
  plan_name: z.string().max(120).optional(),
});

function verifySignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const cleanSig = signatureHeader.replace(/^sha256=/i, "").trim();
  const a = Buffer.from(cleanSig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function getTiersConfig(): Promise<MarketerTiersConfig> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "marketer_tiers_config" } });
    if (row) return { ...DEFAULT_TIERS_CONFIG, ...JSON.parse(row.value) };
  } catch {
    // fallback
  }
  return DEFAULT_TIERS_CONFIG;
}

export async function POST(req: NextRequest) {
  const secret = process.env.PLATFORM_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "Webhook integration is not configured yet (PLATFORM_WEBHOOK_SECRET missing)" },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const sig = req.headers.get("x-mister-smart-signature");
  if (!verifySignature(rawBody, sig, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = webhookSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const payload = parsed.data;

  // Idempotency check
  const existingEvent = await prisma.integrationEvent.findUnique({
    where: { idempotencyKey: payload.event_id },
  });
  if (existingEvent) {
    return NextResponse.json({ ok: true, duplicate: true, status: existingEvent.status });
  }

  await prisma.integrationEvent.create({
    data: {
      idempotencyKey: payload.event_id,
      source: "EXISTING_PLATFORM",
      eventType: payload.event_type,
      payloadJson: rawBody,
      status: "PROCESSING",
    },
  });

  try {
    if (payload.event_type === "subscription.activated") {
      if (!payload.referral_code) {
        await prisma.integrationEvent.update({
          where: { idempotencyKey: payload.event_id },
          data: { status: "IGNORED_NO_REFERRAL" },
        });
        return NextResponse.json({ ok: true, skipped: "No referral_code provided" });
      }

      const refCode = await prisma.referralCode.findUnique({
        where: { code: payload.referral_code },
        include: { marketer: true },
      });

      if (!refCode || !refCode.isActive || refCode.marketer.status !== "ACTIVE") {
        await prisma.integrationEvent.update({
          where: { idempotencyKey: payload.event_id },
          data: { status: "IGNORED_INACTIVE_MARKETER" },
        });
        return NextResponse.json({ ok: true, skipped: "Marketer or referral code is not active" });
      }

      const tiersConfig = await getTiersConfig();
      const confirmedCount = await prisma.conversion.count({
        where: { marketerId: refCode.marketerId, status: "CONFIRMED" },
      });

      const activeTiers = tiersConfig.tiers
        .filter((t) => t.isActive && confirmedCount >= t.minConversions)
        .sort((a, b) => b.minConversions - a.minConversions);

      const matchedTier = activeTiers[0] || tiersConfig.tiers[0];
      const commissionAmount =
        matchedTier.type === "PERCENTAGE"
          ? Number(((payload.amount * matchedTier.value) / 100).toFixed(2))
          : matchedTier.value;

      const conversion = await prisma.conversion.create({
        data: {
          idempotencyKey: `conv_${payload.event_id}`,
          marketerId: refCode.marketerId,
          externalRef: payload.subscription_id,
          amount: payload.amount,
          currency: payload.currency,
          status: "CONFIRMED",
          verifiedBy: "PLATFORM_WEBHOOK",
          verificationNote: payload.plan_name || "Subscription activated",
        },
      });

      const commission = await prisma.commission.create({
        data: {
          marketerId: refCode.marketerId,
          conversionId: conversion.id,
          ruleSnapshotJson: JSON.stringify(matchedTier),
          amount: commissionAmount,
          currency: payload.currency,
          status: "APPROVED",
          statusReason: `Auto-calculated via ${matchedTier.nameEn}`,
        },
      });

      await prisma.auditLog.create({
        data: {
          action: "WEBHOOK_COMMISSION_CREATED",
          entityType: "Commission",
          entityId: commission.id,
          details: `Sub ${payload.subscription_id} | Ref ${payload.referral_code} | ${commissionAmount} ${payload.currency}`,
        },
      });

      await prisma.integrationEvent.update({
        where: { idempotencyKey: payload.event_id },
        data: { status: "PROCESSED" },
      });

      return NextResponse.json({
        ok: true,
        conversionId: conversion.id,
        commissionId: commission.id,
        commissionAmount,
        currency: payload.currency,
        tier: matchedTier.id,
      });
    }

    // Handle cancellation / refund
    const existingConv = await prisma.conversion.findFirst({
      where: { externalRef: payload.subscription_id },
    });

    if (existingConv) {
      await prisma.conversion.update({
        where: { id: existingConv.id },
        data: { status: "CANCELLED" },
      });
      await prisma.commission.updateMany({
        where: { conversionId: existingConv.id },
        data: { status: "REVERSED", statusReason: `Reversed via ${payload.event_type}` },
      });
      await prisma.auditLog.create({
        data: {
          action: "WEBHOOK_COMMISSION_REVERSED",
          entityType: "Conversion",
          entityId: existingConv.id,
          details: `Sub ${payload.subscription_id} (${payload.event_type})`,
        },
      });
    }

    await prisma.integrationEvent.update({
      where: { idempotencyKey: payload.event_id },
      data: { status: "PROCESSED" },
    });

    return NextResponse.json({ ok: true, reversed: Boolean(existingConv) });
  } catch {
    await prisma.integrationEvent.update({
      where: { idempotencyKey: payload.event_id },
      data: { status: "FAILED" },
    });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
