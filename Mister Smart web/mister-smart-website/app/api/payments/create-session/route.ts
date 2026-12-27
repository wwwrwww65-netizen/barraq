import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  createTamqinPayment,
  getPaymentGatewayRuntime,
  resolveAuthoritativePlanQuote,
  TamqinApiError,
} from "@/lib/tamqin";
import { findCloudRestaurantByOwner, isCloudAdminConfigured } from "@/server/integrations/cloud-admin-client";
import { validateActiveReferralCode } from "@/server/auth/owner-account-sync";

const createSessionSchema = z.object({
  planId: z.string().trim().min(2).max(50),
  locale: z.enum(["ar", "en"]).optional().default("ar"),
  fullName: z.string().trim().max(120).optional(),
  businessName: z.string().trim().max(150).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.union([z.string().email(), z.literal("")]).optional()
  ),
  notes: z.string().trim().max(1000).optional().default(""),
  actionType: z.enum(["ACTIVATE", "RENEW", "UPGRADE"]).optional(),
  referralCode: z.string().trim().max(64).optional().default(""),
  source: z.enum(["CHECKOUT", "ACCOUNT"]).optional().default("CHECKOUT"),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`pay_session:${ip}`, 12, 60_000)) {
    return NextResponse.json({ error: "Too many payment attempts. Please wait a minute." }, { status: 429 });
  }

  try {
    const rawBody = await req.json();
    const parsed = createSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "يرجى التأكد من صحة البيانات المدخلة.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const runtime = await getPaymentGatewayRuntime();

    if (!runtime.config.enabled || !runtime.apiKey) {
      return NextResponse.json(
        {
          error:
            d.locale === "en"
              ? "Online card payment is currently unavailable. Please choose bank transfer or WhatsApp."
              : "بوابة الدفع الإلكتروني غير مفعّلة حالياً، يرجى اختيار التحويل البنكي أو التفعيل عبر واتساب.",
        },
        { status: 503 }
      );
    }

    // Authoritative server-side price lookup (NEVER trust any price sent from browser)
    const quote = await resolveAuthoritativePlanQuote(d.planId, runtime.config.usdSarRate);
    if (!quote) {
      return NextResponse.json(
        { error: d.locale === "en" ? "Invalid or unavailable plan selected." : "الباقة المختارة غير صالحة." },
        { status: 400 }
      );
    }

    // Check logged-in customer session & linked restaurant (enables instant 2-sec auto-activation!)
    const session = await getSession();
    let userId: string | null = null;
    let restaurantId: string | null = null;
    let hubDeviceId: string | null = null;
    let customerName = (d.fullName || "").trim();
    let customerPhone = (d.phone || "").trim();
    let customerEmail = (d.email || "").trim() || null;
    let businessName = (d.businessName || "").trim() || null;
    let boundReferralCode: string | null = null;
    let resolvedActionType: "ACTIVATE" | "RENEW" | "UPGRADE" = d.actionType || "ACTIVATE";

    if (session?.userId && session.userId !== "admin-owner") {
      const user = await prisma.user.findUnique({
        where: { id: session.userId },
        include: { customerProfile: true },
      });
      if (user) {
        userId = user.id;
        if (!customerName) customerName = user.fullName;
        if (!customerPhone) customerPhone = user.phone || "";
        if (!customerEmail && !user.email.endsWith("@pos.mr-smart.local")) customerEmail = user.email;
        if (!businessName && user.customerProfile?.company) businessName = user.customerProfile.company;
        restaurantId = user.customerProfile?.restaurantId || null;
        hubDeviceId = user.customerProfile?.hubDeviceId || null;

        if (isCloudAdminConfigured()) {
          try {
            const lookup = await findCloudRestaurantByOwner({
              webUserId: user.id,
              hubDeviceId: hubDeviceId || undefined,
              email: customerEmail || undefined,
              phone: customerPhone || undefined,
            });
            if (lookup.found && lookup.restaurant) {
              restaurantId = lookup.restaurant.id;
              hubDeviceId = lookup.restaurant.hubDeviceId || hubDeviceId;
              if (!businessName) businessName = lookup.restaurant.restaurantName || null;
              if (lookup.restaurant.referralCode) boundReferralCode = lookup.restaurant.referralCode;
              if (!d.actionType) {
                resolvedActionType =
                  lookup.restaurant.status === "active" || lookup.restaurant.status === "grace"
                    ? "RENEW"
                    : "ACTIVATE";
              }
            }
          } catch {
            // non-critical lookup failure
          }
        }
      }
    }

    if (d.source === "CHECKOUT" && (customerName.length < 2 || customerPhone.length < 6)) {
      return NextResponse.json(
        {
          error:
            d.locale === "en"
              ? "Please enter your full name and phone number."
              : "يرجى إدخال الاسم الكامل ورقم الجوال بشكل صحيح.",
        },
        { status: 400 }
      );
    }
    if (!customerName) customerName = "MISTER SMART Customer";

    // Resolve referral code with strict priority: bound restaurant > ms_ref cookie > manual input
    const cookieRef = await validateActiveReferralCode(req.cookies.get("ms_ref")?.value);
    const manualRef = await validateActiveReferralCode(d.referralCode);
    const referralCode = boundReferralCode || cookieRef || manualRef || null;

    const referenceCode = `MS-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;
    const idempotencyKey = `tmq_${referenceCode}_${crypto.randomBytes(4).toString("hex")}`;
    const planDisplayName = d.locale === "en" ? quote.titleEn : quote.titleAr;

    // Create Order (for logged-in users) or Lead (for guest checkout)
    let orderId: string | null = null;
    let leadId: string | null = null;

    if (userId) {
      const order = await prisma.order.create({
        data: {
          referenceCode,
          userId,
          status: "NEW",
          totalAmount: quote.sarAmount,
          currency: "SAR",
          restaurantId,
          hubDeviceId,
          planId: quote.planId,
          actionType: resolvedActionType,
          referralCode,
          paymentMethod: "TAMQIN_ONLINE_CARD",
          notes: d.notes || planDisplayName,
          items: {
            create: {
              title: planDisplayName,
              quantity: 1,
              unitPrice: quote.sarAmount,
              currency: "SAR",
            },
          },
        },
      });
      orderId = order.id;
    } else {
      const lead = await prisma.lead.create({
        data: {
          fullName: customerName,
          contact: customerPhone || customerEmail || "-",
          subject: `دفع إلكتروني تمكين [${referenceCode}] — ${quote.titleAr}`,
          message: [
            `المرجع: ${referenceCode}`,
            `الباقة: ${quote.titleAr} (${quote.sarAmount} SAR ≈ $${quote.usdFormatted} USD)`,
            businessName ? `المنشأة: ${businessName}` : "",
            customerEmail ? `البريد: ${customerEmail}` : "",
            referralCode ? `كود الإحالة: ${referralCode}` : "",
            d.notes ? `ملاحظات: ${d.notes}` : "",
          ]
            .filter(Boolean)
            .join(" | "),
          referralCode,
          status: "PENDING_PAYMENT",
        },
      });
      leadId = lead.id;
    }

    // Create local PaymentTransaction BEFORE calling Tamqin
    const tx = await prisma.paymentTransaction.create({
      data: {
        referenceCode,
        provider: "TAMQIN",
        mode: runtime.effectiveMode,
        idempotencyKey,
        status: "INITIATED",
        amountMinor: quote.usdAmountMinor,
        amountDecimal: quote.usdAmount,
        currency: "USD",
        sarAmount: quote.sarAmount,
        planId: quote.planId,
        planName: planDisplayName,
        actionType: resolvedActionType,
        locale: d.locale,
        customerName,
        customerPhone,
        customerEmail,
        businessName,
        referralCode,
        userId,
        orderId,
        leadId,
        restaurantId,
        hubDeviceId,
      },
    });

    // Always build public HTTPS callback URLs matching the registered domain
    const configuredSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://mr-smart.basmasoft.com")
      .trim()
      .replace(/\/+$/, "");
    const callbackOrigin = configuredSiteUrl.startsWith("https://")
      ? configuredSiteUrl
      : "https://mr-smart.basmasoft.com";

    const successUrl = `${callbackOrigin}/${d.locale}/checkout/success?ref=${encodeURIComponent(referenceCode)}`;
    const cancelUrl = `${callbackOrigin}/${d.locale}/checkout/cancel?ref=${encodeURIComponent(referenceCode)}`;
    const webhookUrl = `${callbackOrigin}/api/payments/tamqin/webhook`;

    const description = `${planDisplayName} — ${businessName || customerName} (${referenceCode})`;

    try {
      const tamqinRes = await createTamqinPayment({
        apiKey: runtime.apiKey,
        apiBaseUrl: runtime.config.apiBaseUrl,
        idempotencyKey,
        amountMinor: quote.usdAmountMinor,
        currency: "USD",
        externalReference: referenceCode,
        description,
        successUrl,
        cancelUrl,
        webhookUrl,
      });

      const resolvedMode: "TEST" | "LIVE" =
        tamqinRes.mode?.toLowerCase() === "live"
          ? "LIVE"
          : tamqinRes.mode?.toLowerCase() === "test"
            ? "TEST"
            : runtime.effectiveMode;

      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          providerPaymentId: tamqinRes.id,
          checkoutUrl: tamqinRes.checkout_url,
          mode: resolvedMode,
          status: "PENDING",
          rawMetaJson: JSON.stringify(tamqinRes),
        },
      });

      await prisma.auditLog.create({
        data: {
          actorId: userId || undefined,
          action: "TAMQIN_SESSION_CREATED",
          entityType: "PaymentTransaction",
          entityId: tx.id,
          details: `Ref ${referenceCode} | Pay ${tamqinRes.id} | $${quote.usdFormatted} USD (${quote.sarAmount} SAR) | Plan ${quote.planId} | Mode ${resolvedMode}`,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          configured: true,
          provider: "TAMQIN",
          mode: resolvedMode,
          referenceCode,
          providerPaymentId: tamqinRes.id,
          checkoutUrl: tamqinRes.checkout_url,
          amountUsd: quote.usdFormatted,
          currency: "USD",
          sarAmount: quote.sarAmount,
        },
        { status: 201 }
      );
    } catch (apiErr) {
      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          status: "FAILED",
          rawMetaJson: JSON.stringify({
            error: apiErr instanceof Error ? apiErr.message : "tamqin_create_failed",
          }),
        },
      });
      const msg = apiErr instanceof TamqinApiError ? apiErr.message : "Could not connect to Tamqin payment gateway.";
      return NextResponse.json(
        {
          error:
            d.locale === "en"
              ? `Payment gateway error: ${msg}`
              : `تعذر إنشاء جلسة الدفع عبر تمكين: ${msg}`,
        },
        { status: 502 }
      );
    }
  } catch {
    return NextResponse.json({ error: "Could not create payment session" }, { status: 500 });
  }
}
