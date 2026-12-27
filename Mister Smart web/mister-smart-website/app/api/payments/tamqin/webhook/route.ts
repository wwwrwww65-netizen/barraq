import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import {
  fetchTamqinPayment,
  getPaymentGatewayRuntime,
  syncAndFinalizeTamqinPayment,
  verifyTamqinWebhookSignature,
} from "@/lib/tamqin";

export const dynamic = "force-dynamic";

function collectCandidateObjects(root: Record<string, unknown>): Record<string, unknown>[] {
  const list: Record<string, unknown>[] = [];
  const pushIfObj = (v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      list.push(v as Record<string, unknown>);
    }
  };
  // Prefer nested payment/data objects before root so envelope `id` ("evt_...") never shadows payment `id` ("pay_...")
  const dataObj = root.data && typeof root.data === "object" && !Array.isArray(root.data)
    ? (root.data as Record<string, unknown>)
    : null;
  if (dataObj) {
    pushIfObj(dataObj.payment);
    pushIfObj(dataObj.object);
    pushIfObj(dataObj);
  }
  pushIfObj(root.payment);
  pushIfObj(root.object);
  list.push(root);
  return list;
}

function extractField(obj: Record<string, unknown>, keys: string[]): string {
  const objects = collectCandidateObjects(obj);
  for (const rec of objects) {
    for (const k of keys) {
      const v = rec[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
  }
  return "";
}

function extractPaymentId(obj: Record<string, unknown>): string {
  const objects = collectCandidateObjects(obj);
  // 1. Explicit `payment_id` field anywhere
  for (const rec of objects) {
    if (typeof rec.payment_id === "string" && rec.payment_id.trim()) {
      return rec.payment_id.trim();
    }
  }
  // 2. Any `id` starting with `pay_` (Tamqin payment ID format)
  for (const rec of objects) {
    if (typeof rec.id === "string" && rec.id.trim().startsWith("pay_")) {
      return rec.id.trim();
    }
  }
  // 3. Fallback to first non-event `id` (skipping `evt_...` webhook envelope IDs)
  for (const rec of objects) {
    if (typeof rec.id === "string" && rec.id.trim() && !rec.id.trim().startsWith("evt_")) {
      return rec.id.trim();
    }
  }
  return "";
}

export async function POST(req: NextRequest) {
  const runtime = await getPaymentGatewayRuntime();
  if (!runtime.webhookSecret || !runtime.apiKey) {
    return NextResponse.json(
      { error: "Tamqin payment gateway credentials are not configured on server" },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const signatureHeader =
    req.headers.get("x-tamqin-signature") || req.headers.get("X-Tamqin-Signature") || null;

  // Step 1: Strict cryptographic signature verification on raw body
  const sigValid = verifyTamqinWebhookSignature(rawBody, signatureHeader, runtime.webhookSecret);
  if (!sigValid) {
    return NextResponse.json({ error: "Invalid X-Tamqin-Signature" }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const paymentId = extractPaymentId(payload);
  const externalRef = extractField(payload, ["external_reference", "referenceCode"]);
  const eventType = extractField(payload, ["event", "event_type", "type", "status"]) || "tamqin.payment";
  const bodyHash = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 16);
  const eventKey = `tmq_wh_${paymentId || externalRef || "evt"}_${eventType}_${bodyHash}`;

  const existingEvent = await prisma.integrationEvent.findUnique({
    where: { idempotencyKey: eventKey },
  });
  if (existingEvent && existingEvent.status === "PROCESSED") {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  if (!existingEvent) {
    try {
      await prisma.integrationEvent.create({
        data: {
          idempotencyKey: eventKey,
          source: "TAMQIN",
          eventType,
          payloadJson: rawBody,
          status: "PROCESSING",
        },
      });
    } catch {
      // Concurrent duplicate webhook delivery hit unique constraint — safely acknowledge
      return NextResponse.json({ ok: true, duplicate: true });
    }
  }

  try {
    // Find matching local PaymentTransaction
    let tx = paymentId
      ? await prisma.paymentTransaction.findUnique({ where: { providerPaymentId: paymentId } })
      : null;
    if (!tx && externalRef) {
      tx = await prisma.paymentTransaction.findUnique({ where: { referenceCode: externalRef } });
    }

    if (!tx) {
      await prisma.integrationEvent.update({
        where: { idempotencyKey: eventKey },
        data: { status: "IGNORED_UNKNOWN_ORDER" },
      });
      return NextResponse.json({ ok: true, ignored: "No matching local payment transaction" });
    }

    // Always prefer our own stored Tamqin payment ID over untrusted webhook fields
    const remoteId = tx.providerPaymentId || paymentId;
    if (!remoteId) {
      await prisma.integrationEvent.update({
        where: { idempotencyKey: eventKey },
        data: { status: "IGNORED_NO_PAYMENT_ID" },
      });
      return NextResponse.json({ ok: true, ignored: "Missing Tamqin payment ID" });
    }

    // Step 2: Defense-in-Depth Server-to-Server Re-Verification against Tamqin GET API
    const verifiedRemote = await fetchTamqinPayment({
      apiKey: runtime.apiKey,
      apiBaseUrl: runtime.config.apiBaseUrl,
      paymentId: remoteId,
    });

    const outcome = await syncAndFinalizeTamqinPayment(tx.id, verifiedRemote, "WEBHOOK");

    await prisma.integrationEvent.update({
      where: { idempotencyKey: eventKey },
      data: { status: "PROCESSED" },
    });

    return NextResponse.json({
      ok: true,
      referenceCode: tx.referenceCode,
      paymentId: remoteId,
      status: outcome.status,
      autoActivated: outcome.autoActivated,
    });
  } catch (err) {
    await prisma.integrationEvent
      .update({
        where: { idempotencyKey: eventKey },
        data: { status: "FAILED" },
      })
      .catch(() => {});
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook processing failed" },
      { status: 500 }
    );
  }
}
