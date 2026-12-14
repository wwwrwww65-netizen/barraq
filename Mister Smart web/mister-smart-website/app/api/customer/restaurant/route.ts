import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { DEFAULT_PRICING_SAR, type EditablePricing } from "@/lib/currency";
import { getPublicSiteSettings } from "@/lib/site-settings";
import {
  CloudApiError,
  createCloudActivationRequestFromWeb,
  findCloudRestaurantByOwner,
  isCloudAdminConfigured,
  patchCloudRestaurant,
  removeCloudDevice,
  type CloudLicense,
  type CloudSubscriptionEvent,
} from "@/server/integrations/cloud-admin-client";
import { validateActiveReferralCode } from "@/server/auth/owner-account-sync";

export const dynamic = "force-dynamic";

async function loadEditablePricing(): Promise<EditablePricing> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "pricing_config" } });
    if (row) {
      return { ...DEFAULT_PRICING_SAR, ...JSON.parse(row.value) };
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_PRICING_SAR;
}

async function resolveOwnerRestaurant(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { customerProfile: true },
  });
  if (!user) return { user: null, restaurant: null, events: [] as CloudSubscriptionEvent[] };

  let restaurant: CloudLicense | null = null;
  let events: CloudSubscriptionEvent[] = [];

  if (isCloudAdminConfigured()) {
    try {
      const lookup = await findCloudRestaurantByOwner({
        webUserId: user.id,
        hubDeviceId: user.customerProfile?.hubDeviceId || undefined,
        email: user.email.endsWith("@pos.mr-smart.local") ? undefined : user.email,
        phone: user.phone || undefined,
      });
      if (lookup.found && lookup.restaurant) {
        restaurant = lookup.restaurant;
        events = lookup.events || [];
        // Keep CustomerProfile synced if discovered via email/phone
        if (
          user.customerProfile?.restaurantId !== restaurant.id ||
          user.customerProfile?.hubDeviceId !== restaurant.hubDeviceId
        ) {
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
        }
      }
    } catch {
      // cloud temporarily unreachable — return graceful fallback
    }
  }

  return { user, restaurant, events };
}

function getPlanTitleAndPrice(planId: string, pricing: EditablePricing, extraDevices = 1) {
  switch (planId) {
    case "monthly":
      return { titleAr: "الباقة الشهرية (محلي + سحابي)", amount: pricing.monthly, days: 30 };
    case "yearly":
      return { titleAr: "الباقة السنوية (محلي + سحابي)", amount: pricing.yearly, days: 365 };
    case "lifetime-local":
      return { titleAr: "النسخة الدائمة المحلية (LAN مدى الحياة)", amount: pricing.lifetimeLocal, days: null };
    case "lifetime-cloud":
      return { titleAr: "النسخة الدائمة الشاملة (محلي + سحابي)", amount: pricing.lifetimeCloud, days: 365 };
    case "annual-maintenance":
      return { titleAr: "تجديد الصيانة والدعم السحابي السنوي", amount: pricing.annualMaintenance, days: 365 };
    case "extra_devices":
      return { titleAr: `إضافة ${extraDevices} جهاز إضافي`, amount: 0, days: null };
    default:
      return null;
  }
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [{ user, restaurant, events }, pricing, siteSettings, orders, tickets] = await Promise.all([
    resolveOwnerRestaurant(session.userId),
    loadEditablePricing(),
    getPublicSiteSettings(),
    prisma.order.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { items: true },
    }),
    prisma.supportTicket.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const refCookie = req.cookies.get("ms_ref")?.value || "";
  const validRefCookie = await validateActiveReferralCode(refCookie);

  // If restaurant exists and is unattributed but browser holds a valid ms_ref cookie, bind it cleanly
  if (restaurant && !restaurant.referralCode && validRefCookie) {
    try {
      const patched = await patchCloudRestaurant(restaurant.id, { referralCode: validRefCookie });
      if (patched?.license) {
        restaurant.referralCode = patched.license.referralCode;
      }
    } catch {
      // ignore non-critical referral bind error
    }
  }

  return NextResponse.json({
    ok: true,
    cloudConfigured: isCloudAdminConfigured(),
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
    restaurant,
    events,
    orders: orders.map((o) => ({
      id: o.id,
      referenceCode: o.referenceCode,
      status: o.status,
      totalAmount: Number(o.totalAmount),
      currency: o.currency,
      planId: o.planId,
      actionType: o.actionType,
      referralCode: o.referralCode,
      paymentMethod: o.paymentMethod,
      notes: o.notes,
      createdAt: o.createdAt.toISOString(),
      items: o.items.map((it) => ({ title: it.title, quantity: it.quantity, unitPrice: Number(it.unitPrice) })),
    })),
    tickets: tickets.map((t) => ({
      id: t.id,
      referenceCode: t.referenceCode,
      subject: t.subject,
      priority: t.priority,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
    })),
    pricing,
    contact: {
      whatsappNumber: siteSettings.contact.whatsappNumber,
      phoneNumber: siteSettings.contact.phoneNumber,
      supportEmail: siteSettings.contact.email,
    },
    hasReferralCookie: Boolean(validRefCookie),
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const action = String(body.action || "");
    const { user, restaurant } = await resolveOwnerRestaurant(session.userId);
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // 1. Bind referral code (only once, if restaurant is not yet attributed)
    if (action === "bind_referral_code") {
      if (!restaurant) {
        return NextResponse.json({ error: "restaurant_not_linked" }, { status: 404 });
      }
      if (restaurant.referralCode) {
        return NextResponse.json({ error: "referral_already_bound", referralCode: restaurant.referralCode }, { status: 409 });
      }
      const validCode = await validateActiveReferralCode(body.referralCode);
      if (!validCode) {
        return NextResponse.json({ error: "invalid_referral_code" }, { status: 400 });
      }
      await patchCloudRestaurant(restaurant.id, { referralCode: validCode });
      return NextResponse.json({ ok: true, referralCode: validCode });
    }

    // 2. Revoke a secondary POS device linked to this owner's restaurant
    if (action === "revoke_device") {
      if (!restaurant) {
        return NextResponse.json({ error: "restaurant_not_linked" }, { status: 404 });
      }
      const deviceId = String(body.deviceId || "").trim();
      if (!deviceId) {
        return NextResponse.json({ error: "deviceId_required" }, { status: 400 });
      }
      if (deviceId === restaurant.hubDeviceId) {
        return NextResponse.json({ error: "cannot_revoke_hub_device" }, { status: 400 });
      }
      const belongs = (restaurant.linkedDevices || []).some((d) => d.deviceId === deviceId);
      if (!belongs) {
        return NextResponse.json({ error: "device_not_found" }, { status: 404 });
      }
      await removeCloudDevice(restaurant.id, deviceId);
      return NextResponse.json({ ok: true, revoked: deviceId });
    }

    // 3. Request primary Hub PC transfer
    if (action === "request_hub_transfer") {
      const newHubDeviceId = String(body.newHubDeviceId || "").trim().slice(0, 200);
      const reason = String(body.reason || "").trim().slice(0, 1000);
      if (!newHubDeviceId) {
        return NextResponse.json({ error: "new_hub_device_required" }, { status: 400 });
      }
      const refCode = `HT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const ticket = await prisma.supportTicket.create({
        data: {
          referenceCode: refCode,
          userId: user.id,
          productOrService: "MISTER SMART POS",
          issueType: "HUB_TRANSFER",
          priority: "HIGH",
          status: "NEW",
          subject: `طلب نقل الجهاز الرئيسي (Hub) — ${restaurant?.restaurantName || user.fullName}`,
          messages: {
            create: {
              senderId: user.id,
              body: `المطعم: ${restaurant?.restaurantName || "-"}\nالجهاز الحالي: ${restaurant?.hubDeviceId || "-"}\nالجهاز الجديد: ${newHubDeviceId}\nالسبب: ${reason || "استبدال الجهاز الرئيسي"}`,
            },
          },
        },
      });
      return NextResponse.json({ ok: true, ticket });
    }

    // 4. Create Subscription / Renewal / Upgrade / Extra Devices Order
    if (action === "create_subscription_order") {
      const planId = String(body.planId || "").trim();
      const extraDevices = Math.max(1, Math.min(100, Number(body.extraDevices) || 1));
      const pricing = await loadEditablePricing();
      const planInfo = getPlanTitleAndPrice(planId, pricing, extraDevices);
      if (!planInfo) {
        return NextResponse.json({ error: "invalid_plan" }, { status: 400 });
      }

      const rawActionType = String(body.actionType || "").toUpperCase();
      const actionType = ["ACTIVATE", "RENEW", "UPGRADE", "EXTRA_DEVICES"].includes(rawActionType)
        ? rawActionType
        : planId === "extra_devices"
          ? "EXTRA_DEVICES"
          : restaurant && (restaurant.status === "active" || restaurant.status === "grace")
            ? "RENEW"
            : "ACTIVATE";

      // Resolve referral code with strict immutability:
      // Existing bound restaurant referral > ms_ref cookie > user-typed code
      let resolvedRef = restaurant?.referralCode || "";
      if (!resolvedRef) {
        const cookieRef = await validateActiveReferralCode(req.cookies.get("ms_ref")?.value);
        const manualRef = await validateActiveReferralCode(body.referralCode);
        resolvedRef = cookieRef || manualRef || "";
        if (resolvedRef && restaurant) {
          patchCloudRestaurant(restaurant.id, { referralCode: resolvedRef }).catch(() => {});
        }
      }

      const referenceCode = `MS-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto
        .randomBytes(2)
        .toString("hex")
        .toUpperCase()}`;

      const hubDeviceId = restaurant?.hubDeviceId || String(body.hubDeviceId || "").trim() || null;
      const paymentMethod = String(body.paymentMethod || "BANK_TRANSFER_WHATSAPP").slice(0, 60);
      const customerNotes = String(body.notes || "").trim().slice(0, 800);

      const order = await prisma.order.create({
        data: {
          referenceCode,
          userId: user.id,
          status: "NEW",
          totalAmount: planInfo.amount,
          currency: "SAR",
          restaurantId: restaurant?.id || null,
          hubDeviceId,
          planId,
          actionType,
          referralCode: resolvedRef || null,
          paymentMethod,
          notes: customerNotes || planInfo.titleAr,
          items: {
            create: {
              title: planInfo.titleAr,
              quantity: planId === "extra_devices" ? extraDevices : 1,
              unitPrice: planInfo.amount,
              currency: "SAR",
            },
          },
        },
      });

      // Mirror directly into Cloud Server's activation_requests queue so it appears in /ar/admin -> Licenses -> Requests!
      if (hubDeviceId) {
        createCloudActivationRequestFromWeb({
          type: planId === "extra_devices" ? "extra_devices" : "activation",
          actionType: actionType.toLowerCase() as "activate" | "renew" | "upgrade" | "extra_devices",
          hubDeviceId,
          restaurantName: restaurant?.restaurantName || user.fullName,
          phone: restaurant?.ownerPhone || user.phone || "",
          ownerEmail: restaurant?.ownerEmail || (user.email.endsWith("@pos.mr-smart.local") ? "" : user.email),
          requestedPlan: planId,
          requestedDevicesCount: planId === "extra_devices" ? extraDevices : 0,
          currentAllowed: restaurant?.deviceLimit || 1,
          referralCode: resolvedRef || undefined,
          amount: planInfo.amount,
          currency: "SAR",
          message: `طلب من بوابة العميل (${referenceCode}): ${planInfo.titleAr}${customerNotes ? ` — ${customerNotes}` : ""}`,
        }).catch(() => {});
      }

      return NextResponse.json(
        {
          ok: true,
          order: {
            id: order.id,
            referenceCode: order.referenceCode,
            planId,
            planTitle: planInfo.titleAr,
            totalAmount: planInfo.amount,
            currency: "SAR",
            actionType,
            referralCode: resolvedRef || null,
            hubDeviceId,
            restaurantName: restaurant?.restaurantName || user.fullName,
          },
        },
        { status: 201 }
      );
    }

    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  } catch (err) {
    const status = err instanceof CloudApiError ? err.status : 400;
    const message = err instanceof Error ? err.message : "request_failed";
    return NextResponse.json({ error: message }, { status });
  }
}
