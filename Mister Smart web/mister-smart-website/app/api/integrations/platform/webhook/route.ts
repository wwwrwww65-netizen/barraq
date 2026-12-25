import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getTierRenewalValue } from "@/lib/commissions-config";
import {
  computeSubAffiliateCommission,
  countQualifiedSubMarketers,
  getMarketerTiersConfig,
} from "@/lib/sub-affiliate";

const webhookSchema = z.object({
  event_id: z.string().min(4).max(120),
  event_type: z.enum([
    "subscription.activated",
    "subscription.renewed",
    "subscription.cancelled",
    "subscription.refunded",
  ]),
  referral_code: z.string().min(2).max(64).optional(),
  subscription_id: z.string().min(2).max(120),
  invoice_id: z.string().max(120).optional(),
  amount: z.number().nonnegative(),
  currency: z.string().min(3).max(10).default("SAR"),
  plan_name: z.string().max(120).optional(),
  restaurant_name: z.string().max(200).optional(),
});

function verifySignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const cleanSig = signatureHeader.replace(/^sha256=/i, "").trim();
  const a = Buffer.from(cleanSig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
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
    if (payload.event_type === "subscription.activated" || payload.event_type === "subscription.renewed") {
      const isRenewal = payload.event_type === "subscription.renewed";

      if (!payload.referral_code) {
        await prisma.integrationEvent.update({
          where: { idempotencyKey: payload.event_id },
          data: { status: "IGNORED_NO_REFERRAL" },
        });
        return NextResponse.json({ ok: true, skipped: "No referral_code provided" });
      }

      if (payload.amount <= 0) {
        await prisma.integrationEvent.update({
          where: { idempotencyKey: payload.event_id },
          data: { status: "IGNORED_ZERO_AMOUNT" },
        });
        return NextResponse.json({ ok: true, skipped: "Zero amount subscription event" });
      }

      const rawCode = payload.referral_code.trim();
      let refCode = await prisma.referralCode.findUnique({
        where: { code: rawCode },
        include: {
          marketer: {
            include: {
              user: { select: { fullName: true } },
            },
          },
        },
      });
      if (!refCode && rawCode !== rawCode.toUpperCase()) {
        refCode = await prisma.referralCode.findUnique({
          where: { code: rawCode.toUpperCase() },
          include: {
            marketer: {
              include: {
                user: { select: { fullName: true } },
              },
            },
          },
        });
      }
      if (!refCode && rawCode !== rawCode.toLowerCase()) {
        refCode = await prisma.referralCode.findUnique({
          where: { code: rawCode.toLowerCase() },
          include: {
            marketer: {
              include: {
                user: { select: { fullName: true } },
              },
            },
          },
        });
      }

      if (!refCode || !refCode.isActive || refCode.marketer.status !== "ACTIVE") {
        await prisma.integrationEvent.update({
          where: { idempotencyKey: payload.event_id },
          data: { status: "IGNORED_INACTIVE_MARKETER" },
        });
        return NextResponse.json({ ok: true, skipped: "Marketer or referral code is not active" });
      }

      const tiersConfig = await getMarketerTiersConfig();
      const confirmedCount = await prisma.conversion.count({
        where: { marketerId: refCode.marketerId, status: "CONFIRMED" },
      });

      const activeTiers = tiersConfig.tiers
        .filter((t) => t.isActive && confirmedCount >= t.minConversions)
        .sort((a, b) => b.minConversions - a.minConversions);

      const matchedTier = activeTiers[0] || tiersConfig.tiers[0];
      const appliedRate = isRenewal ? getTierRenewalValue(matchedTier) : matchedTier.value;
      const commissionAmount =
        matchedTier.type === "PERCENTAGE"
          ? Number(((payload.amount * appliedRate) / 100).toFixed(2))
          : appliedRate;

      const externalRef = payload.invoice_id
        ? `${payload.subscription_id}::${payload.invoice_id}`
        : payload.subscription_id;
      const eventLabelAr = isRenewal ? "تجديد اشتراك" : "تفعيل اشتراك جديد";
      const planSuffix = payload.plan_name ? ` (${payload.plan_name})` : "";
      const restSuffix = payload.restaurant_name ? ` — ${payload.restaurant_name}` : "";
      const rateSuffix =
        matchedTier.type === "PERCENTAGE" ? `${appliedRate}%` : `${appliedRate} ${payload.currency}`;

      const conversion = await prisma.conversion.create({
        data: {
          idempotencyKey: `conv_${payload.event_id}`,
          marketerId: refCode.marketerId,
          externalRef,
          amount: payload.amount,
          currency: payload.currency,
          status: "CONFIRMED",
          verifiedBy: "PLATFORM_WEBHOOK",
          verificationNote: `${eventLabelAr}${planSuffix}${restSuffix}`,
        },
      });

      const commission = await prisma.commission.create({
        data: {
          marketerId: refCode.marketerId,
          conversionId: conversion.id,
          commissionType: "DIRECT",
          ruleSnapshotJson: JSON.stringify({
            ...matchedTier,
            commissionType: "DIRECT",
            appliedRate,
            isRenewal,
            eventType: payload.event_type,
            planName: payload.plan_name || null,
            restaurantName: payload.restaurant_name || null,
            invoiceId: payload.invoice_id || null,
          }),
          amount: commissionAmount,
          currency: payload.currency,
          status: "APPROVED",
          statusReason: `${isRenewal ? "عمولة تجديد تلقائية" : "عمولة تفعيل تلقائية"} (${rateSuffix}) — ${matchedTier.nameAr}`,
        },
      });

      await prisma.auditLog.create({
        data: {
          action: isRenewal ? "WEBHOOK_RENEWAL_COMMISSION_CREATED" : "WEBHOOK_COMMISSION_CREATED",
          entityType: "Commission",
          entityId: commission.id,
          details: `Sub ${payload.subscription_id}${payload.invoice_id ? ` | Inv ${payload.invoice_id}` : ""} | Ref ${refCode.code} | Rate ${rateSuffix} | ${commissionAmount} ${payload.currency}`,
        },
      });

      // Tier-2 Sub-Affiliate Team Leader Commission (separate bonus from company; sub-marketer keeps 100%)
      let subAffiliateCommissionId: string | null = null;
      let subAffiliateCommissionAmount = 0;
      const sponsorId = refCode.marketer.referredByMarketerId;
      const subCfg = tiersConfig.subAffiliate;

      if (sponsorId && sponsorId !== refCode.marketerId && subCfg.enabled) {
        const sponsor = await prisma.marketerProfile.findUnique({
          where: { id: sponsorId },
          include: { user: { select: { fullName: true } } },
        });

        if (sponsor && sponsor.status === "ACTIVE") {
          const teamCounts = await countQualifiedSubMarketers(sponsor.id, subCfg.requireSubConversion);
          const subCalc = computeSubAffiliateCommission({
            config: subCfg,
            qualifiedTeamCount: teamCounts.qualifiedCount,
            isRenewal,
            saleAmount: payload.amount,
            subMarketerCommissionAmount: commissionAmount,
          });

          if (subCalc.eligible && subCalc.commissionAmount > 0) {
            const subMarketerName = refCode.marketer.user?.fullName || refCode.code;
            const baseLabelAr =
              subCfg.calculationBase === "SUB_COMMISSION" ? "من عمولة المسوق" : "من قيمة الاشتراك";
            const subCommission = await prisma.commission.create({
              data: {
                marketerId: sponsor.id,
                conversionId: conversion.id,
                commissionType: "SUB_AFFILIATE",
                ruleSnapshotJson: JSON.stringify({
                  commissionType: "SUB_AFFILIATE",
                  appliedRate: subCalc.appliedRate,
                  calculationBase: subCfg.calculationBase,
                  baseAmount: subCalc.baseAmount,
                  isRenewal,
                  eventType: payload.event_type,
                  sourceMarketerId: refCode.marketerId,
                  sourceMarketerName: subMarketerName,
                  sourceReferralCode: refCode.code,
                  qualifiedTeamSize: teamCounts.qualifiedCount,
                  minActiveMarketers: subCfg.minActiveMarketers,
                  planName: payload.plan_name || null,
                  restaurantName: payload.restaurant_name || null,
                  invoiceId: payload.invoice_id || null,
                }),
                amount: subCalc.commissionAmount,
                currency: payload.currency,
                status: "APPROVED",
                statusReason: `عمولة فريق (${subCalc.appliedRate}% ${baseLabelAr} — ${isRenewal ? "تجديد" : "تفعيل"}) عبر المسوق: ${subMarketerName}`,
              },
            });

            subAffiliateCommissionId = subCommission.id;
            subAffiliateCommissionAmount = subCalc.commissionAmount;

            await prisma.auditLog.create({
              data: {
                action: "WEBHOOK_SUB_AFFILIATE_COMMISSION_CREATED",
                entityType: "Commission",
                entityId: subCommission.id,
                details: `Sponsor ${sponsor.user.fullName} (${teamCounts.qualifiedCount}/${subCfg.minActiveMarketers}) | Sub ${subMarketerName} (${refCode.code}) | Rate ${subCalc.appliedRate}% (${subCfg.calculationBase}) | ${subCalc.commissionAmount} ${payload.currency}`,
              },
            });
          }
        }
      }

      await prisma.integrationEvent.update({
        where: { idempotencyKey: payload.event_id },
        data: { status: "PROCESSED" },
      });

      return NextResponse.json({
        ok: true,
        isRenewal,
        appliedRate,
        conversionId: conversion.id,
        commissionId: commission.id,
        commissionAmount,
        subAffiliateCommissionId,
        subAffiliateCommissionAmount,
        currency: payload.currency,
        tier: matchedTier.id,
      });
    }

    // Handle cancellation / refund (prefer exact invoice match, fallback to latest confirmed for subscription)
    const compositeRef = payload.invoice_id
      ? `${payload.subscription_id}::${payload.invoice_id}`
      : null;

    let existingConv = compositeRef
      ? await prisma.conversion.findFirst({
          where: { externalRef: compositeRef, status: "CONFIRMED" },
          orderBy: { createdAt: "desc" },
        })
      : null;

    if (!existingConv && payload.invoice_id) {
      existingConv = await prisma.conversion.findFirst({
        where: { externalRef: payload.invoice_id, status: "CONFIRMED" },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!existingConv) {
      existingConv = await prisma.conversion.findFirst({
        where: {
          status: "CONFIRMED",
          OR: [
            { externalRef: payload.subscription_id },
            { externalRef: { startsWith: `${payload.subscription_id}::` } },
          ],
        },
        orderBy: { createdAt: "desc" },
      });
    }

    if (existingConv) {
      await prisma.conversion.update({
        where: { id: existingConv.id },
        data: { status: "CANCELLED" },
      });
      await prisma.commission.updateMany({
        where: { conversionId: existingConv.id, status: { notIn: ["PAID"] } },
        data: { status: "REVERSED", statusReason: `تم العكس تلقائياً بسبب ${payload.event_type}` },
      });
      await prisma.auditLog.create({
        data: {
          action: "WEBHOOK_COMMISSION_REVERSED",
          entityType: "Conversion",
          entityId: existingConv.id,
          details: `Sub ${payload.subscription_id}${payload.invoice_id ? ` | Inv ${payload.invoice_id}` : ""} (${payload.event_type})`,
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
