import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { checkRateLimit } from "@/lib/security/rate-limit";

const checkoutSchema = z.object({
  planId: z.string().min(2).max(50),
  planName: z.string().min(2).max(150),
  amountDisplay: z.string().min(1).max(60),
  fullName: z.string().min(2).max(120),
  businessName: z.string().max(150).optional(),
  phone: z.string().min(6).max(40),
  email: z.string().email().optional().or(z.literal("")),
  country: z.string().max(80).optional(),
  paymentMethod: z.enum(["BANK_TRANSFER", "WHATSAPP_DIRECT"]),
  notes: z.string().max(1500).optional(),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`checkout:${ip}`, 15, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid checkout input", details: parsed.error.flatten() }, { status: 400 });
    }

    const referenceCode = `MS-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const referralCode = req.cookies.get("ms_ref")?.value || null;
    const d = parsed.data;

    const summary = [
      `المرجع: ${referenceCode}`,
      `الباقة: ${d.planName} (${d.amountDisplay})`,
      `طريقة الدفع: ${d.paymentMethod === "BANK_TRANSFER" ? "تحويل بنكي" : "تفعيل مباشر عبر واتساب"}`,
      d.businessName ? `المنشأة: ${d.businessName}` : "",
      d.country ? `الدولة: ${d.country}` : "",
      d.email ? `البريد: ${d.email}` : "",
      referralCode ? `كود الإحالة: ${referralCode}` : "",
      d.notes ? `ملاحظات: ${d.notes}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    await prisma.lead.create({
      data: {
        fullName: d.fullName,
        contact: d.phone,
        subject: `طلب اشتراك [${referenceCode}] — ${d.planName}`,
        message: summary,
        referralCode,
        status: "NEW",
      },
    });

    await prisma.auditLog.create({
      data: {
        action: "CHECKOUT_ORDER_SUBMITTED",
        entityType: "Lead",
        entityId: referenceCode,
        details: `${d.planName} | ${d.fullName}${referralCode ? ` | Ref: ${referralCode}` : ""}`,
      },
    });

    return NextResponse.json({ ok: true, referenceCode, referralCode }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Could not process order" }, { status: 500 });
  }
}
