export interface CloudServices {
  lan: boolean;
  cloud: boolean;
}

export interface CloudDeviceSyncHealth {
  localRevision?: number;
  serverRevision?: number;
  revision?: number;
  pendingCount: number;
  failedCount: number;
  oldestPendingAt: number;
  verifiedAt: number;
  inSync: boolean;
}

export interface CloudLinkedDevice {
  deviceId: string;
  name?: string;
  hostname?: string;
  role: string;
  ip: string;
  isHub?: boolean;
  active?: boolean;
  lastSeen: number;
  source: "lan" | "cloud" | "both";
  syncHealth?: CloudDeviceSyncHealth | null;
}

export interface CloudLicense {
  id: string;
  hubDeviceId: string;
  deviceId: string;
  restaurantName: string;
  name: string;
  branch: string;
  phone: string;
  ownerPhone: string;
  ownerEmail: string;
  tax: string;
  adminUsername: string;
  adminFullName: string;
  notes: string;
  status: "active" | "trial" | "grace" | "expired" | "blocked" | string;
  plan: string;
  licenseType: "trial" | "monthly" | "yearly" | "lifetime-local" | "lifetime-cloud" | "custom" | string;
  offlineForever: boolean;
  inGracePeriod: boolean;
  allowedClients: number;
  deviceLimit: number;
  services: CloudServices;
  trialStartedAt: number | null;
  trialEndsAt: number | null;
  licenseStartedAt: number | null;
  licenseEndsAt: number | null;
  graceEndsAt: number | null;
  effectiveEndsAt: number | null;
  referralCode: string;
  referredAt: number | null;
  webUserId: string;
  linkedDevices: CloudLinkedDevice[];
  lastDevicesSyncAt: number | null;
  createdAt: number;
  updatedAt: number;
  signedLicense?: {
    payload: string;
    signature: string;
    alg: string;
    keyId: string;
  } | null;
}

export interface CloudActivationRequest {
  id: string;
  type: string;
  actionType: string;
  status: string;
  deviceId: string;
  hubDeviceId: string;
  clientDeviceId: string;
  restaurantName: string;
  branch: string;
  phone: string;
  ownerEmail: string;
  tax: string;
  adminUsername: string;
  adminFullName: string;
  currentAllowed: number;
  requestedDevicesCount: number;
  requestedPlan: string;
  requestedDays: number | null;
  referralCode: string;
  amount: number | null;
  currency: string;
  message: string;
  createdAt: number;
  updatedAt: number;
}

export interface CloudSubscriptionEvent {
  id: string;
  idempotencyKey: string;
  restaurantId: string;
  eventType: string;
  plan: string;
  licenseType: string;
  amount: number;
  currency: string;
  referralCode: string;
  invoiceId: string;
  actor: string;
  notes: string;
  webhookStatus: string;
  webhookAttempts: number;
  webhookLastError: string;
  createdAt: number;
  deliveredAt: number | null;
}

export class CloudApiError extends Error {
  status: number;
  code: string;
  payload: unknown;

  constructor(message: string, status = 500, code = "cloud_api_error", payload: unknown = null) {
    super(message);
    this.name = "CloudApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

function getBaseUrl(): string {
  return (process.env.CLOUD_API_BASE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
}

function getAdminKey(): string {
  return (process.env.CLOUD_ADMIN_KEY || "").trim();
}

export function isCloudAdminConfigured(): boolean {
  return getAdminKey().length >= 16;
}

async function cloudFetch<T>(
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number } = {}
): Promise<T> {
  const adminKey = getAdminKey();
  if (!adminKey) {
    throw new CloudApiError(
      "CLOUD_ADMIN_KEY is not configured on the website server.",
      503,
      "cloud_not_configured"
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);

  try {
    const res = await fetch(`${getBaseUrl()}${path}`, {
      method: options.method || "GET",
      headers: {
        "x-admin-key": adminKey,
        ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
      signal: controller.signal,
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw: text };
    }

    if (!res.ok) {
      const errCode = typeof parsed.error === "string" ? parsed.error : `http_${res.status}`;
      throw new CloudApiError(errCode, res.status, errCode, parsed);
    }

    return parsed as T;
  } catch (err) {
    if (err instanceof CloudApiError) throw err;
    const msg = err instanceof Error ? err.message : "cloud_unreachable";
    throw new CloudApiError(msg, 503, "cloud_unreachable");
  } finally {
    clearTimeout(timeout);
  }
}

export async function getCloudAdminOverview(): Promise<{
  ok: boolean;
  serverTime: number;
  licenses: CloudLicense[];
  requests: CloudActivationRequest[];
}> {
  return cloudFetch("/admin/overview");
}

export async function getCloudSubscriptionEvents(restaurantId?: string): Promise<{
  ok: boolean;
  events: CloudSubscriptionEvent[];
}> {
  const path = restaurantId
    ? `/admin/restaurants/${encodeURIComponent(restaurantId)}/events`
    : "/admin/subscription-events";
  return cloudFetch(path);
}

export async function createCloudRestaurant(payload: {
  name: string;
  hubDeviceId?: string;
  deviceLimit?: number;
  status?: string;
  plan?: string;
  durationDays?: number | null;
  licenseEndsAt?: number | string | null;
  services?: CloudServices;
  phone?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  referralCode?: string;
  branch?: string;
  tax?: string;
  adminUsername?: string;
  adminFullName?: string;
  notes?: string;
  amount?: number;
  currency?: string;
  invoiceId?: string;
  actor?: string;
}): Promise<{
  restaurantId: string;
  licenseKey: string;
  hubAuthSecret: string;
  license: CloudLicense;
}> {
  return cloudFetch("/admin/restaurants", { method: "POST", body: payload });
}

export async function patchCloudRestaurant(
  restaurantId: string,
  payload: Record<string, unknown>
): Promise<{ success: boolean; license: CloudLicense }> {
  return cloudFetch(`/admin/restaurants/${encodeURIComponent(restaurantId)}`, {
    method: "PATCH",
    body: payload,
  });
}

export async function deleteCloudRestaurant(restaurantId: string): Promise<{ ok: boolean }> {
  return cloudFetch(`/admin/restaurants/${encodeURIComponent(restaurantId)}`, {
    method: "DELETE",
  });
}

export async function removeCloudDevice(
  restaurantId: string,
  deviceId: string
): Promise<{ success: boolean; removed: boolean }> {
  return cloudFetch(
    `/admin/restaurants/${encodeURIComponent(restaurantId)}/devices/${encodeURIComponent(deviceId)}`,
    { method: "DELETE" }
  );
}

export async function createCloudPairingCode(
  restaurantId: string,
  label?: string
): Promise<{
  ok: boolean;
  pairingId: string;
  code: string;
  expiresAt: number;
  restaurantId: string;
  restaurantName: string;
  deviceLimit: number;
}> {
  return cloudFetch(`/admin/restaurants/${encodeURIComponent(restaurantId)}/pairing-code`, {
    method: "POST",
    body: { label: label || "Admin Relink" },
  });
}

export async function transferCloudHub(
  restaurantId: string,
  newHubDeviceId: string
): Promise<{ ok: boolean; license: CloudLicense; hubAuthSecret: string }> {
  return cloudFetch(`/admin/restaurants/${encodeURIComponent(restaurantId)}/transfer-hub`, {
    method: "POST",
    body: { newHubDeviceId },
  });
}

export async function applyCloudSubscription(
  restaurantId: string,
  payload: {
    action: "activate" | "renew" | "upgrade" | "extra_devices" | "refund";
    plan?: string;
    durationDays?: number | null;
    licenseEndsAt?: number | string | null;
    deviceLimit?: number;
    extraDevices?: number;
    services?: CloudServices;
    extendFromCurrent?: boolean;
    amount?: number;
    currency?: string;
    referralCode?: string;
    invoiceId?: string;
    idempotencyKey?: string;
    actor?: string;
    notes?: string;
  }
): Promise<{ ok: boolean; license: CloudLicense; event: CloudSubscriptionEvent }> {
  return cloudFetch(`/admin/restaurants/${encodeURIComponent(restaurantId)}/subscription`, {
    method: "POST",
    body: payload,
  });
}

export async function approveCloudRequest(
  requestId: string,
  payload: {
    plan?: string;
    status?: string;
    durationDays?: number | null;
    licenseEndsAt?: number | string | null;
    allowedClients?: number;
    services?: CloudServices;
    extendFromCurrent?: boolean;
    amount?: number;
    currency?: string;
    referralCode?: string;
    notes?: string;
    actor?: string;
  }
): Promise<{ ok: boolean; license: CloudLicense }> {
  return cloudFetch(`/admin/requests/${encodeURIComponent(requestId)}/approve`, {
    method: "POST",
    body: payload,
  });
}

export async function deleteCloudRequest(requestId: string): Promise<{ ok: boolean }> {
  return cloudFetch(`/admin/requests/${encodeURIComponent(requestId)}`, {
    method: "DELETE",
  });
}

export async function retryCloudSubscriptionWebhook(eventId: string): Promise<{
  ok: boolean;
  result: { ok: boolean; status: string; error?: string };
  event: CloudSubscriptionEvent;
}> {
  return cloudFetch(`/admin/subscription-events/${encodeURIComponent(eventId)}/retry-webhook`, {
    method: "POST",
  });
}

export async function consumeDesktopHandoff(
  code: string,
  opts: { referralCode?: string; webUserId?: string } = {}
): Promise<{ ok: boolean; intent: string; restaurant: CloudLicense }> {
  return cloudFetch("/admin/auth/consume-handoff", {
    method: "POST",
    body: {
      code,
      ...(opts.referralCode ? { referralCode: opts.referralCode } : {}),
      ...(opts.webUserId ? { webUserId: opts.webUserId } : {}),
    },
  });
}

export async function verifyCloudOwner(
  identifier: string,
  password: string
): Promise<{ ok: boolean; restaurant: CloudLicense }> {
  return cloudFetch("/admin/auth/verify-owner", {
    method: "POST",
    body: { identifier, password },
  });
}

export async function findCloudRestaurantByOwner(query: {
  webUserId?: string;
  hubDeviceId?: string;
  email?: string;
  phone?: string;
}): Promise<{
  found: boolean;
  restaurant: CloudLicense | null;
  events: CloudSubscriptionEvent[];
}> {
  const params = new URLSearchParams();
  if (query.webUserId) params.set("webUserId", query.webUserId);
  if (query.hubDeviceId) params.set("hubDeviceId", query.hubDeviceId);
  if (query.email) params.set("email", query.email);
  if (query.phone) params.set("phone", query.phone);
  return cloudFetch(`/admin/restaurants/by-owner?${params.toString()}`);
}

export async function createCloudActivationRequestFromWeb(payload: {
  type: "activation" | "extra_devices" | "renewal" | "upgrade";
  actionType: "activate" | "renew" | "upgrade" | "extra_devices";
  hubDeviceId: string;
  restaurantName: string;
  phone?: string;
  ownerEmail?: string;
  requestedPlan?: string;
  requestedDevicesCount?: number;
  currentAllowed?: number;
  referralCode?: string;
  amount?: number;
  currency?: string;
  message?: string;
}): Promise<{ ok: boolean; requestId: string }> {
  const baseUrl = getBaseUrl();
  const res = await fetch(`${baseUrl}/v1/licenses/activation-requests`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: payload.type === "extra_devices" ? "extra_devices" : "permanent_activate",
      actionType: payload.actionType,
      deviceId: payload.hubDeviceId,
      hubDeviceId: payload.hubDeviceId,
      restaurantName: payload.restaurantName,
      phone: payload.phone || "",
      ownerEmail: payload.ownerEmail || "",
      requestedPlan: payload.requestedPlan || "",
      requestedDevicesCount: payload.requestedDevicesCount || 0,
      currentAllowed: payload.currentAllowed || 1,
      referralCode: payload.referralCode || "",
      amount: payload.amount ?? null,
      currency: payload.currency || "SAR",
      message: payload.message || "",
    }),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; requestId?: string; error?: string };
  if (!res.ok) {
    throw new CloudApiError(data.error || `http_${res.status}`, res.status, data.error || "request_failed", data);
  }
  return { ok: true, requestId: data.id || data.requestId || "" };
}
