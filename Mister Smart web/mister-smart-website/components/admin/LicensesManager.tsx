"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  CreditCard,
  Crown,
  Edit3,
  HardDrive,
  History,
  Inbox,
  KeyRound,
  Laptop,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { DEFAULT_PRICING_SAR, type EditablePricing } from "@/lib/currency";
import type {
  CloudActivationRequest,
  CloudLicense,
  CloudSubscriptionEvent,
} from "@/server/integrations/cloud-admin-client";

type SubTab = "restaurants" | "requests" | "events";

interface LicenseMarketerMeta {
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

interface LicensesApiResponse {
  configured: boolean;
  serverTime: number;
  licenses: CloudLicense[];
  requests: CloudActivationRequest[];
  events: CloudSubscriptionEvent[];
  marketersByCode?: Record<string, LicenseMarketerMeta>;
  error?: string;
}

function formatDate(ts: number | null | undefined, isAr: boolean): string {
  if (!ts) return isAr ? "—" : "—";
  try {
    return new Date(ts).toLocaleDateString(isAr ? "ar-SA" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
}

function formatDateTime(ts: number | null | undefined, isAr: boolean): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString(isAr ? "ar-SA" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function daysRemaining(ts: number | null | undefined, now: number): number | null {
  if (!ts) return null;
  return Math.ceil((ts - now) / 86_400_000);
}

export function LicensesManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [subTab, setSubTab] = useState<SubTab>("restaurants");
  const [data, setData] = useState<LicensesApiResponse | null>(null);
  const [pricing, setPricing] = useState<EditablePricing>(DEFAULT_PRICING_SAR);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [expandedDevicesId, setExpandedDevicesId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pairingByRestaurant, setPairingByRestaurant] = useState<
    Record<string, { code: string; expiresAt: number }>
  >({});

  // Modals
  const [subModalLicense, setSubModalLicense] = useState<CloudLicense | null>(null);
  const [editModalLicense, setEditModalLicense] = useState<CloudLicense | null>(null);
  const [approveModalReq, setApproveModalReq] = useState<CloudActivationRequest | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Subscription Modal State
  const [subForm, setSubForm] = useState({
    action: "activate" as "activate" | "renew" | "upgrade" | "extra_devices" | "refund",
    plan: "monthly",
    durationDays: "",
    deviceLimit: "",
    extraDevices: "1",
    amount: "",
    currency: "SAR",
    referralCode: "",
    invoiceId: "",
    notes: "",
    lan: true,
    cloud: true,
  });

  // Create Modal State
  const [createForm, setCreateForm] = useState({
    name: "",
    hubDeviceId: "",
    phone: "",
    ownerEmail: "",
    plan: "monthly",
    status: "active",
    deviceLimit: "2",
    durationDays: "",
    amount: "",
    referralCode: "",
    notes: "",
    lan: true,
    cloud: true,
  });

  // Edit / Transfer Modal State
  const [editForm, setEditForm] = useState({
    restaurantName: "",
    phone: "",
    ownerEmail: "",
    referralCode: "",
    deviceLimit: "2",
    status: "active",
    lan: true,
    cloud: true,
    notes: "",
    newHubDeviceId: "",
  });

  // Approve Request Modal State
  const [approveForm, setApproveForm] = useState({
    plan: "monthly",
    durationDays: "",
    allowedClients: "2",
    amount: "",
    currency: "SAR",
    referralCode: "",
    notes: "",
    lan: true,
    cloud: true,
  });

  const showToast = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 4500);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [licRes, priceRes] = await Promise.all([
        fetch("/api/admin/licenses", { cache: "no-store" }),
        fetch("/api/public/pricing", { cache: "no-store" }).catch(() => null),
      ]);
      const licJson = (await licRes.json()) as LicensesApiResponse;
      if (!licRes.ok && licJson.error) {
        setError(licJson.error);
      }
      setData(licJson);
      if (priceRes && priceRes.ok) {
        const pj = await priceRes.json();
        if (pj?.pricing) setPricing(pj.pricing);
      }
    } catch {
      setError(isAr ? "تعذر الاتصال بخادم التراخيص." : "Failed to reach licenses API.");
    } finally {
      setLoading(false);
    }
  }, [isAr]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const now = data?.serverTime || Date.now();
  const licenses = data?.licenses || [];
  const requests = data?.requests || [];
  const events = data?.events || [];
  const marketersByCode = useMemo(() => data?.marketersByCode || {}, [data?.marketersByCode]);

  const lookupMarketer = useCallback(
    (code?: string | null): LicenseMarketerMeta | null => {
      const key = (code || "").trim().toUpperCase();
      if (!key) return null;
      return marketersByCode[key] || null;
    },
    [marketersByCode]
  );

  const restaurantNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const lic of licenses) {
      map.set(lic.id, lic.restaurantName || lic.name || lic.id.slice(0, 8));
    }
    return map;
  }, [licenses]);

  const stats = useMemo(() => {
    let active = 0;
    let trial = 0;
    let grace = 0;
    let expiredOrBlocked = 0;
    let localLifetime = 0;
    let totalDevices = 0;
    for (const lic of licenses) {
      if (lic.status === "active") active++;
      else if (lic.status === "trial") trial++;
      else if (lic.status === "grace") grace++;
      else expiredOrBlocked++;
      if (lic.licenseType === "lifetime-local") localLifetime++;
      totalDevices += (lic.linkedDevices || []).filter((d) => d.active !== false).length;
    }
    const pendingRequests = requests.filter((r) => r.status === "pending").length;
    return {
      total: licenses.length,
      active,
      trial,
      grace,
      expiredOrBlocked,
      localLifetime,
      totalDevices,
      pendingRequests,
    };
  }, [licenses, requests]);

  const filteredLicenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return licenses.filter((lic) => {
      if (statusFilter === "active" && lic.status !== "active") return false;
      if (statusFilter === "trial" && lic.status !== "trial") return false;
      if (statusFilter === "grace" && lic.status !== "grace") return false;
      if (statusFilter === "expired_blocked" && !["expired", "blocked"].includes(lic.status)) return false;
      if (statusFilter === "lifetime-local" && lic.licenseType !== "lifetime-local") return false;
      if (statusFilter === "referred" && !lic.referralCode) return false;
      if (!q) return true;
      const mk = lookupMarketer(lic.referralCode);
      const hay = [
        lic.restaurantName,
        lic.hubDeviceId,
        lic.phone,
        lic.ownerPhone,
        lic.ownerEmail,
        lic.referralCode,
        mk?.fullName,
        mk?.sponsorName,
        lic.adminUsername,
        lic.notes,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [licenses, search, statusFilter, lookupMarketer]);

  function copyText(id: string, value: string) {
    if (!value) return;
    navigator.clipboard?.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  function defaultAmountForPlan(plan: string): number {
    switch (plan) {
      case "monthly":
        return pricing.monthly;
      case "yearly":
        return pricing.yearly;
      case "lifetime-local":
        return pricing.lifetimeLocal;
      case "lifetime-cloud":
        return pricing.lifetimeCloud;
      case "annual-maintenance":
        return pricing.annualMaintenance;
      default:
        return 0;
    }
  }

  function openSubscriptionModal(lic: CloudLicense) {
    const isAlreadyPaid = lic.status === "active" || lic.status === "grace";
    const defaultPlan: string =
      lic.licenseType === "lifetime-cloud"
        ? "annual-maintenance"
        : lic.licenseType === "yearly"
          ? "yearly"
          : "monthly";
    setSubForm({
      action: isAlreadyPaid ? "renew" : "activate",
      plan: defaultPlan,
      durationDays: "",
      deviceLimit: String(lic.deviceLimit || 2),
      extraDevices: "1",
      amount: String(defaultAmountForPlan(defaultPlan)),
      currency: "SAR",
      referralCode: lic.referralCode || "",
      invoiceId: "",
      notes: "",
      lan: true,
      cloud: defaultPlan !== "lifetime-local",
    });
    setSubModalLicense(lic);
  }

  function applySubPlanPreset(plan: string) {
    setSubForm((prev) => ({
      ...prev,
      plan,
      amount: plan === "custom" ? prev.amount : String(defaultAmountForPlan(plan)),
      lan: true,
      cloud: plan !== "lifetime-local",
    }));
  }

  function openEditModal(lic: CloudLicense) {
    setEditForm({
      restaurantName: lic.restaurantName || lic.name || "",
      phone: lic.ownerPhone || lic.phone || "",
      ownerEmail: lic.ownerEmail || "",
      referralCode: lic.referralCode || "",
      deviceLimit: String(lic.deviceLimit || 2),
      status: lic.status || "active",
      lan: lic.services?.lan !== false,
      cloud: lic.services?.cloud !== false,
      notes: lic.notes || "",
      newHubDeviceId: "",
    });
    setEditModalLicense(lic);
  }

  function openApproveModal(req: CloudActivationRequest) {
    const plan = req.requestedPlan || (req.type === "extra_devices" ? "extra_devices" : "monthly");
    const amt = req.amount != null ? req.amount : defaultAmountForPlan(plan);
    setApproveForm({
      plan: plan === "extra_devices" ? "monthly" : plan,
      durationDays: req.requestedDays ? String(req.requestedDays) : "",
      allowedClients: String(
        req.type === "extra_devices"
          ? (req.currentAllowed || 1) + (req.requestedDevicesCount || 1)
          : Math.max(2, req.currentAllowed || 2)
      ),
      amount: amt > 0 ? String(amt) : "",
      currency: req.currency || "SAR",
      referralCode: req.referralCode || "",
      notes: "",
      lan: true,
      cloud: plan !== "lifetime-local",
    });
    setApproveModalReq(req);
  }

  async function submitSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!subModalLicense) return;
    setBusyId(subModalLicense.id);
    try {
      const res = await fetch("/api/admin/licenses/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "subscription",
          restaurantId: subModalLicense.id,
          action: subForm.action,
          plan: subForm.plan,
          durationDays: subForm.durationDays ? Number(subForm.durationDays) : undefined,
          deviceLimit: subForm.action !== "extra_devices" && subForm.deviceLimit ? Number(subForm.deviceLimit) : undefined,
          extraDevices: subForm.action === "extra_devices" ? Number(subForm.extraDevices || 1) : undefined,
          services: { lan: subForm.lan, cloud: subForm.cloud },
          extendFromCurrent: subForm.action === "renew",
          amount: Number(subForm.amount) || 0,
          currency: subForm.currency || "SAR",
          referralCode: subForm.referralCode.trim() || undefined,
          invoiceId: subForm.invoiceId.trim() || undefined,
          notes: subForm.notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "failed");
      setSubModalLicense(null);
      showToast(
        "ok",
        isAr
          ? "تم تنفيذ العملية وتحديث الترخيص وإشعار البرنامج بنجاح."
          : "Subscription updated and synced live."
      );
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function submitCreateRestaurant(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create");
    try {
      const res = await fetch("/api/admin/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: createForm.name.trim(),
          hubDeviceId: createForm.hubDeviceId.trim() || undefined,
          phone: createForm.phone.trim(),
          ownerPhone: createForm.phone.trim(),
          ownerEmail: createForm.ownerEmail.trim() || undefined,
          plan: createForm.plan,
          status: createForm.status,
          deviceLimit: Number(createForm.deviceLimit) || 2,
          durationDays: createForm.durationDays ? Number(createForm.durationDays) : undefined,
          services: { lan: createForm.lan, cloud: createForm.cloud },
          amount: Number(createForm.amount) || 0,
          currency: "SAR",
          referralCode: createForm.referralCode.trim() || undefined,
          notes: createForm.notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "failed");
      setShowCreateModal(false);
      setCreateForm({
        name: "",
        hubDeviceId: "",
        phone: "",
        ownerEmail: "",
        plan: "monthly",
        status: "active",
        deviceLimit: "2",
        durationDays: "",
        amount: "",
        referralCode: "",
        notes: "",
        lan: true,
        cloud: true,
      });
      showToast("ok", isAr ? "تم إنشاء ترخيص المطعم بنجاح." : "Restaurant license created.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function submitEditRestaurant(e: React.FormEvent) {
    e.preventDefault();
    if (!editModalLicense) return;
    setBusyId(editModalLicense.id);
    try {
      const res = await fetch("/api/admin/licenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantId: editModalLicense.id,
          restaurantName: editForm.restaurantName.trim(),
          phone: editForm.phone.trim(),
          ownerPhone: editForm.phone.trim(),
          ownerEmail: editForm.ownerEmail.trim(),
          referralCode: editForm.referralCode.trim(),
          deviceLimit: Number(editForm.deviceLimit) || 1,
          status: editForm.status,
          services: { lan: editForm.lan, cloud: editForm.cloud },
          notes: editForm.notes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "failed");
      setEditModalLicense(null);
      showToast("ok", isAr ? "تم حفظ تعديلات المطعم بنجاح." : "Restaurant details updated.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTransferHub() {
    if (!editModalLicense || !editForm.newHubDeviceId.trim()) return;
    if (
      !window.confirm(
        isAr
          ? `تأكيد نقل الجهاز الرئيسي (Hub) لمطعم "${editModalLicense.restaurantName}" إلى المعرّف:\n${editForm.newHubDeviceId.trim()}\nسيتم فصل الجهاز القديم فوراً.`
          : `Transfer primary Hub device to ${editForm.newHubDeviceId.trim()}? The previous hub will be deactivated.`
      )
    ) {
      return;
    }
    setBusyId(editModalLicense.id);
    try {
      const res = await fetch("/api/admin/licenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantId: editModalLicense.id,
          action: "transfer_hub",
          newHubDeviceId: editForm.newHubDeviceId.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "transfer_failed");
      setEditModalLicense(null);
      showToast("ok", isAr ? "تم نقل الجهاز الرئيسي (Hub) بنجاح." : "Hub transferred successfully.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreatePairingCode(lic: CloudLicense) {
    setBusyId(`pair:${lic.id}`);
    try {
      const res = await fetch("/api/admin/licenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantId: lic.id,
          action: "create_pairing_code",
          label: "Admin Relink",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.code) throw new Error(json.error || "pairing_failed");
      setPairingByRestaurant((prev) => ({
        ...prev,
        [lic.id]: { code: String(json.code), expiresAt: Number(json.expiresAt) || Date.now() + 15 * 60_000 },
      }));
      showToast(
        "ok",
        isAr
          ? `تم توليد كود ربط الجهاز: ${json.code} (صالح 15 دقيقة)`
          : `Pairing code generated: ${json.code} (valid 15 min)`
      );
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleKillSwitch(lic: CloudLicense) {
    const nextStatus = lic.status === "blocked" ? "active" : "blocked";
    const msg =
      nextStatus === "blocked"
        ? isAr
          ? `إيقاف فوري لمطعم "${lic.restaurantName}"؟ سيتم قفل البرنامج وقطع السحابة فوراً.`
          : `Immediately block "${lic.restaurantName}"?`
        : isAr
          ? `إعادة تفعيل مطعم "${lic.restaurantName}"؟`
          : `Reactivate "${lic.restaurantName}"?`;
    if (!window.confirm(msg)) return;
    setBusyId(lic.id);
    try {
      const res = await fetch("/api/admin/licenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId: lic.id, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "failed");
      showToast(
        "ok",
        nextStatus === "blocked"
          ? isAr
            ? "تم إيقاف الترخيص فوراً."
            : "License blocked."
          : isAr
            ? "تم إعادة تفعيل الترخيص."
            : "License reactivated."
      );
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteRestaurant(lic: CloudLicense) {
    if (
      !window.confirm(
        isAr
          ? `تحذير: حذف سجل ترخيص مطعم "${lic.restaurantName}" نهائياً من لوحة التحكم؟`
          : `Permanently delete license record for "${lic.restaurantName}"?`
      )
    ) {
      return;
    }
    setBusyId(lic.id);
    try {
      const res = await fetch(`/api/admin/licenses?restaurantId=${encodeURIComponent(lic.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("delete_failed");
      showToast("ok", isAr ? "تم حذف سجل الترخيص." : "License deleted.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeDevice(restaurantId: string, deviceId: string) {
    if (
      !window.confirm(
        isAr
          ? `فصل الجهاز "${deviceId}" من المطعم؟ سيتوقف اتصاله السحابي فوراً.`
          : `Revoke device "${deviceId}" from this restaurant?`
      )
    ) {
      return;
    }
    setBusyId(`${restaurantId}:${deviceId}`);
    try {
      const res = await fetch(
        `/api/admin/licenses?restaurantId=${encodeURIComponent(restaurantId)}&deviceId=${encodeURIComponent(deviceId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("revoke_failed");
      showToast("ok", isAr ? "تم فصل الجهاز بنجاح." : "Device revoked.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function submitApproveRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!approveModalReq) return;
    setBusyId(approveModalReq.id);
    try {
      const res = await fetch("/api/admin/licenses/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "approve_request",
          requestId: approveModalReq.id,
          plan: approveForm.plan,
          durationDays: approveForm.durationDays ? Number(approveForm.durationDays) : undefined,
          allowedClients: Number(approveForm.allowedClients) || 2,
          services: { lan: approveForm.lan, cloud: approveForm.cloud },
          extendFromCurrent: approveModalReq.actionType === "renew",
          amount: Number(approveForm.amount) || 0,
          currency: approveForm.currency || "SAR",
          referralCode: approveForm.referralCode.trim() || undefined,
          notes: approveForm.notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "approve_failed");
      setApproveModalReq(null);
      showToast("ok", isAr ? "تم اعتماد الطلب وتفعيل الترخيص بنجاح." : "Request approved & license updated.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteRequest(requestId: string) {
    if (!window.confirm(isAr ? "حذف هذا الطلب؟" : "Delete this request?")) return;
    setBusyId(requestId);
    try {
      const res = await fetch(`/api/admin/licenses?requestId=${encodeURIComponent(requestId)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("delete_failed");
      showToast("ok", isAr ? "تم حذف الطلب." : "Request deleted.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetryWebhook(eventId: string) {
    setBusyId(eventId);
    try {
      const res = await fetch("/api/admin/licenses/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "retry_webhook", eventId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.result?.error || json.error || "retry_failed");
      }
      showToast("ok", isAr ? "تم إرسال Webhook وتسجيل العمولة بنجاح." : "Webhook delivered successfully.");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Webhook retry failed");
    } finally {
      setBusyId(null);
    }
  }

  function statusBadge(status: string) {
    switch (status) {
      case "active":
        return {
          cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
          label: isAr ? "نشط" : "Active",
        };
      case "trial":
        return {
          cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300",
          label: isAr ? "تجريبي" : "Trial",
        };
      case "grace":
        return {
          cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
          label: isAr ? "فترة سماح" : "Grace Period",
        };
      case "blocked":
        return {
          cls: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300",
          label: isAr ? "موقوف" : "Blocked",
        };
      default:
        return {
          cls: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200",
          label: isAr ? "منتهي" : "Expired",
        };
    }
  }

  function licenseTypeBadge(type: string) {
    switch (type) {
      case "lifetime-local":
        return isAr ? "محلي مدى الحياة (LAN)" : "Lifetime Local (LAN)";
      case "lifetime-cloud":
        return isAr ? "دائم + سحابي" : "Lifetime + Cloud";
      case "yearly":
        return isAr ? "اشتراك سنوي" : "Annual Plan";
      case "monthly":
        return isAr ? "اشتراك شهري" : "Monthly Plan";
      case "trial":
        return isAr ? "تجربة 7 أيام" : "7-Day Trial";
      default:
        return type || (isAr ? "مخصص" : "Custom");
    }
  }

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 text-center text-sm text-slate-600 dark:text-slate-300">
        {isAr ? "جاري الاتصال بخادم التراخيص وتحميل بيانات المطاعم..." : "Loading restaurants & licenses..."}
      </div>
    );
  }

  if (data && !data.configured) {
    return (
      <div className="rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10 p-6 space-y-3">
        <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-extrabold">
          <AlertTriangle className="h-5 w-5" />
          <h2>{isAr ? "يلزم ضبط مفتاح الربط الداخلي (CLOUD_ADMIN_KEY)" : "CLOUD_ADMIN_KEY Not Configured"}</h2>
        </div>
        <p className="text-sm text-amber-900/90 dark:text-amber-100/90 leading-relaxed">
          {isAr
            ? "لإدارة المطاعم والتراخيص والطلبات من داخل هذه اللوحة الموحدة مباشرةً، أضف CLOUD_ADMIN_KEY في ملف البيئة /etc/mister-smart-web/.env (مطابقاً للمفتاح في /etc/mister-casher-cloud/.env) ثم أعد تشغيل خدمة الموقع."
            : "Add CLOUD_ADMIN_KEY to /etc/mister-smart-web/.env matching /etc/mister-casher-cloud/.env and restart the website service."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-bold flex items-center justify-between gap-3 border ${
            toast.kind === "ok"
              ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-500/15 border-red-300 dark:border-red-500/40 text-red-900 dark:text-red-200"
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 p-4 text-sm font-semibold text-red-800 dark:text-red-200 flex items-center justify-between">
          <span>{isAr ? `تنبيه اتصال بالسحابة: ${error}` : `Cloud API Error: ${error}`}</span>
          <button type="button" onClick={loadAll} className="underline text-xs">
            {isAr ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      )}

      {/* Header + Primary Actions */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl btn-brand-gradient text-white flex items-center justify-center shadow-md shadow-purple-500/25">
            <Server className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
              {isAr ? "مركز إدارة المطاعم والتراخيص الموحد" : "Unified Restaurants & Licenses Control Center"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {isAr
                ? "تحكم فوري بالباقات، التفعيل، التجديد، الأجهزة المرتبطة، عمولات المسوقين، ونقل الجهاز الرئيسي."
                : "Live control over subscriptions, activations, renewals, devices, marketer commissions & hub transfers."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCreateForm((prev) => ({
                ...prev,
                amount: String(pricing.monthly),
              }));
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl btn-brand-gradient text-white px-4 py-2 text-xs font-bold shadow-md shadow-purple-500/20"
          >
            <Plus className="h-4 w-4" />
            {isAr ? "إنشاء ترخيص جديد" : "New License"}
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {isAr ? "تحديث" : "Refresh"}
          </button>
        </div>
      </div>

      {/* KPI Summary Bar */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { key: "all", ar: "إجمالي المطاعم", en: "Total", value: stats.total, accent: "text-slate-950 dark:text-white" },
          { key: "active", ar: "نشط مدفوع", en: "Active", value: stats.active, accent: "text-emerald-600 dark:text-emerald-400" },
          { key: "trial", ar: "تجريبي", en: "Trial", value: stats.trial, accent: "text-sky-600 dark:text-sky-400" },
          { key: "grace", ar: "فترة سماح", en: "Grace", value: stats.grace, accent: "text-amber-600 dark:text-amber-400" },
          { key: "expired_blocked", ar: "منتهي / موقوف", en: "Expired/Blocked", value: stats.expiredOrBlocked, accent: "text-red-600 dark:text-red-400" },
          { key: "requests", ar: "طلبات معلّقة", en: "Pending Req", value: stats.pendingRequests, accent: "text-purple-700 dark:text-cyan-400" },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => {
              if (card.key === "requests") {
                setSubTab("requests");
              } else {
                setSubTab("restaurants");
                setStatusFilter(card.key);
              }
            }}
            className="text-start rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-4 hover:border-purple-400 dark:hover:border-cyan-400/50 transition-all"
          >
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{isAr ? card.ar : card.en}</p>
            <p className={`text-2xl font-extrabold mt-1 ${card.accent}`}>{card.value}</p>
          </button>
        ))}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-white/10 pb-3">
        {[
          { id: "restaurants" as SubTab, icon: KeyRound, ar: `المطاعم والتراخيص (${licenses.length})`, en: `Restaurants (${licenses.length})` },
          { id: "requests" as SubTab, icon: Inbox, ar: `طلبات التفعيل والأجهزة (${stats.pendingRequests})`, en: `Requests (${stats.pendingRequests})` },
          { id: "events" as SubTab, icon: History, ar: `سجل الاشتراكات وعمولات Webhook (${events.length})`, en: `Billing & Webhook Log (${events.length})` },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                active
                  ? "btn-brand-gradient text-white shadow-md shadow-purple-500/20"
                  : "border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{isAr ? t.ar : t.en}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: RESTAURANTS & LICENSES */}
      {subTab === "restaurants" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="h-4 w-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isAr
                    ? "ابحث باسم المطعم، Device ID، الجوال، الإيميل، اسم/كود المسوق أو قائد الفريق..."
                    : "Search restaurant, Device ID, phone, email, marketer or team leader..."
                }
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0B1026] ps-10 pe-4 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white"
            >
              <option value="all">{isAr ? "كل الحالات" : "All Statuses"}</option>
              <option value="active">{isAr ? "نشط مدفوع" : "Active"}</option>
              <option value="trial">{isAr ? "تجريبي" : "Trial"}</option>
              <option value="grace">{isAr ? "فترة سماح" : "Grace Period"}</option>
              <option value="expired_blocked">{isAr ? "منتهي / موقوف" : "Expired / Blocked"}</option>
              <option value="lifetime-local">{isAr ? "النسخة المحلية الدائمة" : "Lifetime Local"}</option>
              <option value="referred">{isAr ? "مرتبط بمسوق فقط" : "With Referral Only"}</option>
            </select>
          </div>

          {!filteredLicenses.length ? (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 text-center text-sm text-slate-600 dark:text-slate-300">
              {isAr ? "لا توجد مطاعم مطابقة لخيارات البحث." : "No matching restaurants found."}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLicenses.map((lic) => {
                const st = statusBadge(lic.status);
                const remDays = daysRemaining(lic.effectiveEndsAt, now);
                const activeDevices = (lic.linkedDevices || []).filter((d) => d.active !== false);
                const isExpanded = expandedDevicesId === lic.id;
                const isBusy = busyId === lic.id;
                const activePairing = pairingByRestaurant[lic.id];

                return (
                  <div
                    key={lic.id}
                    className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 space-y-4 hover:border-purple-300 dark:hover:border-cyan-500/30 transition-all"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                            {lic.restaurantName || lic.name}
                          </h3>
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${st.cls}`}>
                            {st.label}
                          </span>
                          <span className="rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-900 dark:text-purple-200 px-2.5 py-0.5 text-xs font-bold">
                            {licenseTypeBadge(lic.licenseType)}
                          </span>
                          {lic.services?.cloud ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-cyan-100 dark:bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 px-2.5 py-0.5 text-[11px] font-bold">
                              <Cloud className="h-3 w-3" /> Cloud
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300 px-2.5 py-0.5 text-[11px] font-bold">
                              <CloudOff className="h-3 w-3" /> {isAr ? "محلي فقط" : "Local Only"}
                            </span>
                          )}
                          {lic.services?.lan !== false && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300 px-2.5 py-0.5 text-[11px] font-bold">
                              <Wifi className="h-3 w-3" /> LAN
                            </span>
                          )}
                          {lic.referralCode && (() => {
                            const mk = lookupMarketer(lic.referralCode);
                            return (
                              <>
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
                                  <Tag className="h-3 w-3" />
                                  {isAr ? "مسوق:" : "Ref:"}{" "}
                                  {mk ? `${mk.fullName} (${lic.referralCode})` : lic.referralCode}
                                </span>
                                {mk?.sponsorName && (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                      mk.sponsorEligible
                                        ? "bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300"
                                        : "bg-purple-100 dark:bg-purple-500/15 text-purple-800 dark:text-purple-200"
                                    }`}
                                  >
                                    <Crown className="h-3 w-3" />
                                    {mk.sponsorEligible
                                      ? isAr
                                        ? `قائد الفريق: ${mk.sponsorName} (+${mk.sponsorRate}%)`
                                        : `Team Leader: ${mk.sponsorName} (+${mk.sponsorRate}%)`
                                      : isAr
                                        ? `فريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`
                                        : `Team: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                          {lic.hubDeviceId && (
                            <button
                              type="button"
                              onClick={() => copyText(lic.id, lic.hubDeviceId)}
                              className="inline-flex items-center gap-1.5 font-mono bg-slate-100 dark:bg-white/5 px-2.5 py-1 rounded-lg hover:bg-purple-100 dark:hover:bg-cyan-500/15 text-slate-900 dark:text-cyan-300"
                              title={isAr ? "نسخ Device ID" : "Copy Device ID"}
                            >
                              <HardDrive className="h-3 w-3" />
                              <span dir="ltr">{lic.hubDeviceId}</span>
                              {copiedId === lic.id ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3 opacity-60" />
                              )}
                            </button>
                          )}
                          {(lic.ownerPhone || lic.phone) && (
                            <span dir="ltr">{lic.ownerPhone || lic.phone}</span>
                          )}
                          {lic.ownerEmail && <span dir="ltr">{lic.ownerEmail}</span>}
                          {lic.adminUsername && (
                            <span>
                              {isAr ? "المدير:" : "Admin:"} {lic.adminFullName || lic.adminUsername}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Validity + Devices Counter */}
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <div className="rounded-xl bg-slate-50 dark:bg-white/5 px-3.5 py-2 text-center min-w-[110px]">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isAr ? "الصلاحية" : "Validity"}
                          </p>
                          <p className="font-extrabold text-slate-950 dark:text-white mt-0.5">
                            {lic.offlineForever || (lic.status === "active" && !lic.licenseEndsAt)
                              ? isAr
                                ? "دائم مدى الحياة"
                                : "Lifetime"
                              : remDays !== null
                                ? remDays > 0
                                  ? isAr
                                    ? `متبقي ${remDays} يوم`
                                    : `${remDays}d left`
                                  : isAr
                                    ? "منتهي"
                                    : "Expired"
                                : "—"}
                          </p>
                          {lic.effectiveEndsAt && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {formatDate(lic.effectiveEndsAt, isAr)}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedDevicesId(isExpanded ? null : lic.id)}
                          className="rounded-xl bg-slate-50 dark:bg-white/5 hover:bg-purple-50 dark:hover:bg-cyan-500/10 px-3.5 py-2 text-center min-w-[95px] border border-transparent hover:border-purple-300 dark:hover:border-cyan-400/40 transition-all"
                        >
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isAr ? "الأجهزة" : "Devices"}
                          </p>
                          <p className="font-extrabold text-slate-950 dark:text-white mt-0.5 inline-flex items-center gap-1">
                            <Laptop className="h-3.5 w-3.5 text-purple-600 dark:text-cyan-400" />
                            {activeDevices.length} / {lic.deviceLimit}
                          </p>
                        </button>
                      </div>
                    </div>

                    {lic.notes && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-white/[0.03] rounded-xl px-3 py-2">
                        {lic.notes}
                      </p>
                    )}

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-white/5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openSubscriptionModal(lic)}
                          className="inline-flex items-center gap-1.5 rounded-xl btn-brand-gradient text-white px-3.5 py-1.5 text-xs font-bold shadow-sm"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          {isAr ? "تفعيل / تجديد / ترقية" : "Activate / Renew"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(lic)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          {isAr ? "تعديل / نقل Hub" : "Edit / Transfer Hub"}
                        </button>
                        {lic.services?.cloud !== false && ["active", "trial", "grace"].includes(lic.status) && (
                          <button
                            type="button"
                            disabled={isBusy || busyId === `pair:${lic.id}`}
                            onClick={() => handleCreatePairingCode(lic)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-300 dark:border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-500/20"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            {busyId === `pair:${lic.id}`
                              ? isAr
                                ? "جارٍ التوليد..."
                                : "Generating..."
                              : isAr
                                ? "كود ربط جهاز"
                                : "Pairing Code"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => toggleKillSwitch(lic)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                            lic.status === "blocked"
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                              : "bg-amber-100 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-500/25"
                          }`}
                        >
                          {lic.status === "blocked" ? (
                            <>
                              <ShieldCheck className="h-3.5 w-3.5" />
                              {isAr ? "إعادة تفعيل" : "Unblock"}
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="h-3.5 w-3.5" />
                              {isAr ? "إيقاف فوري" : "Kill Switch"}
                            </>
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDeleteRestaurant(lic)}
                        className="inline-flex items-center gap-1 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 px-2.5 py-1.5 text-xs font-bold"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {isAr ? "حذف" : "Delete"}
                      </button>
                    </div>

                    {activePairing && (
                      <div className="rounded-xl border border-emerald-300 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                            {isAr
                              ? "رمز ربط / إعادة ربط جهاز (صالح لمرة واحدة لمدة 15 دقيقة):"
                              : "Device Pairing / Relink Code (one-time, valid 15 min):"}
                          </p>
                          <p className="font-mono text-lg font-extrabold tracking-widest text-emerald-700 dark:text-emerald-300" dir="ltr">
                            {activePairing.code}
                          </p>
                          <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                            {isAr
                              ? `ينتهي عند: ${formatDateTime(activePairing.expiresAt, isAr)} — يُدخل في إعدادات الجهاز الفرعي ← إعادة ربط ودمج البيانات`
                              : `Expires: ${formatDateTime(activePairing.expiresAt, isAr)}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyText(`pair:${lic.id}`, activePairing.code)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold"
                        >
                          {copiedId === `pair:${lic.id}` ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              {isAr ? "تم النسخ" : "Copied"}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              {isAr ? "نسخ الكود" : "Copy Code"}
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Expandable Linked Devices */}
                    {isExpanded && (
                      <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {isAr ? "الأجهزة المرتبطة بهذا المطعم" : "Linked Devices"}
                          </h4>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isAr
                              ? `الحد المسموح: ${lic.deviceLimit} جهاز`
                              : `Device Limit: ${lic.deviceLimit}`}
                          </span>
                        </div>
                        {!(lic.linkedDevices || []).length ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {isAr ? "لا توجد أجهزة مسجلة حتى الآن." : "No devices linked yet."}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {lic.linkedDevices.map((dev) => {
                              const isHubDev = Boolean(
                                dev.isHub || dev.role === "hub" || (lic.hubDeviceId && dev.deviceId === lic.hubDeviceId)
                              );
                              const sh = dev.syncHealth;
                              const localRev = sh ? (sh.localRevision ?? sh.revision ?? 0) : 0;
                              const serverRev = sh ? (sh.serverRevision ?? localRev) : 0;
                              const pending = sh ? (Number(sh.pendingCount) || 0) : 0;
                              const failed = sh ? (Number(sh.failedCount) || 0) : 0;
                              const synced = Boolean(sh && sh.inSync && failed === 0);

                              return (
                                <div
                                  key={dev.deviceId}
                                  className="rounded-xl bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                                >
                                  <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono font-bold text-slate-900 dark:text-cyan-300" dir="ltr">
                                        {dev.deviceId}
                                      </span>
                                      {isHubDev && (
                                        <span className="rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-200 px-2 py-0.5 text-[10px] font-bold">
                                          HUB
                                        </span>
                                      )}
                                      <span className="rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300 px-2 py-0.5 text-[10px] font-bold">
                                        {String(dev.source || "cloud").toUpperCase()}
                                      </span>
                                      {sh && (
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                            synced
                                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                                              : failed > 0
                                                ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300"
                                                : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                          }`}
                                        >
                                          {synced
                                            ? isAr
                                              ? `متزامن rev#${localRev}`
                                              : `Synced rev#${localRev}`
                                            : isAr
                                              ? `غير متزامن rev#${localRev}/${serverRev}${pending > 0 ? ` · معلّق ${pending}` : ""}${failed > 0 ? ` · فاشلة ${failed}` : ""}`
                                              : `Out of sync rev#${localRev}/${serverRev}${pending > 0 ? ` · pending ${pending}` : ""}${failed > 0 ? ` · failed ${failed}` : ""}`}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {dev.name || dev.hostname || dev.role || "POS"} {dev.ip ? `• ${dev.ip}` : ""} •{" "}
                                      {isAr ? "آخر ظهور:" : "Last seen:"} {formatDateTime(dev.lastSeen, isAr)}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busyId === `${lic.id}:${dev.deviceId}`}
                                    onClick={() => handleRevokeDevice(lic.id, dev.deviceId)}
                                    className="rounded-lg bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-500/25 px-3 py-1 text-[11px] font-bold"
                                  >
                                    {isAr ? "فصل الجهاز" : "Revoke"}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: ACTIVATION & EXTRA-DEVICE REQUESTS */}
      {subTab === "requests" && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 space-y-4">
          <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
            {isAr ? "طلبات التفعيل والتجديد والأجهزة الإضافية" : "Activation, Renewal & Extra-Device Requests"}
          </h3>
          {!requests.length ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isAr ? "لا توجد طلبات مسجلة حالياً." : "No activation requests recorded yet."}
            </p>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const isPending = req.status === "pending";
                return (
                  <div
                    key={req.id}
                    className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-sm text-slate-950 dark:text-white">
                          {req.restaurantName || (isAr ? "مطعم" : "Restaurant")}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isPending
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                          }`}
                        >
                          {isPending ? (isAr ? "بانتظار الاعتماد" : "Pending") : isAr ? "معتمد" : req.status}
                        </span>
                        <span className="rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-200 px-2.5 py-0.5 text-[11px] font-bold">
                          {req.type === "extra_devices"
                            ? isAr
                              ? `+${req.requestedDevicesCount} جهاز إضافي`
                              : `+${req.requestedDevicesCount} Extra Devices`
                            : req.requestedPlan || req.actionType || req.type}
                        </span>
                        {req.referralCode && (() => {
                          const mk = lookupMarketer(req.referralCode);
                          return (
                            <>
                              <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-bold">
                                {isAr ? "مسوق:" : "Ref:"}{" "}
                                {mk ? `${mk.fullName} (${req.referralCode})` : req.referralCode}
                              </span>
                              {mk?.sponsorName && (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    mk.sponsorEligible
                                      ? "bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300"
                                      : "bg-purple-100 dark:bg-purple-500/15 text-purple-800 dark:text-purple-200"
                                  }`}
                                >
                                  <Crown className="h-3 w-3" />
                                  {mk.sponsorEligible
                                    ? isAr
                                      ? `قائد الفريق: ${mk.sponsorName} (+${mk.sponsorRate}%)`
                                      : `Leader: ${mk.sponsorName} (+${mk.sponsorRate}%)`
                                    : isAr
                                      ? `فريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`
                                      : `Team: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-1">
                        <span className="font-mono" dir="ltr">
                          {req.hubDeviceId || req.deviceId}
                        </span>
                        {req.phone && <span dir="ltr">{req.phone}</span>}
                        {req.ownerEmail && <span dir="ltr">{req.ownerEmail}</span>}
                        {req.amount != null && req.amount > 0 && (
                          <span className="font-bold text-purple-700 dark:text-cyan-400">
                            {req.amount} {req.currency || "SAR"}
                          </span>
                        )}
                        <span>{formatDateTime(req.createdAt, isAr)}</span>
                      </p>
                      {req.message && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">{req.message}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {isPending && (
                        <button
                          type="button"
                          onClick={() => openApproveModal(req)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {isAr ? "اعتماد وتفعيل" : "Approve"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteRequest(req.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 px-3 py-2 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: SUBSCRIPTION EVENTS & WEBHOOK LOG */}
      {subTab === "events" && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {isAr ? "سجل عمليات الاشتراك وإرسال عمولات المسوقين" : "Subscription Events & Marketer Webhook Log"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {isAr
                  ? "كل عملية تفعيل أو تجديد أو استرداد تُسجّل هنا وتُرسل تلقائياً لمحرك عمولات المسوقين مع إمكانية إعادة الإرسال."
                  : "Every activation, renewal, or refund is logged here and dispatched via signed HMAC webhook."}
              </p>
            </div>
          </div>

          {!events.length ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isAr ? "لا توجد عمليات اشتراك مسجلة بعد." : "No subscription events recorded yet."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400">
                    <th className="py-2.5 text-start">{isAr ? "المطعم" : "Restaurant"}</th>
                    <th className="py-2.5 text-start">{isAr ? "الحدث والباقة" : "Event & Plan"}</th>
                    <th className="py-2.5 text-start">{isAr ? "المبلغ" : "Amount"}</th>
                    <th className="py-2.5 text-start">{isAr ? "المسوق" : "Marketer"}</th>
                    <th className="py-2.5 text-start">{isAr ? "حالة Webhook" : "Webhook"}</th>
                    <th className="py-2.5 text-start">{isAr ? "التاريخ" : "Date"}</th>
                    <th className="py-2.5 text-end">{isAr ? "إجراء" : "Action"}</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => {
                    const isDelivered = ev.webhookStatus === "delivered";
                    const isFailed = ev.webhookStatus === "failed";
                    return (
                      <tr key={ev.id} className="border-b border-slate-100 dark:border-white/5">
                        <td className="py-3 font-bold text-slate-900 dark:text-white">
                          {restaurantNameById.get(ev.restaurantId) || ev.restaurantId.slice(0, 8)}
                          <div className="text-[10px] font-mono text-slate-500">{ev.invoiceId}</div>
                        </td>
                        <td className="py-3">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 font-bold ${
                              ev.eventType === "subscription.renewed"
                                ? "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300"
                                : ev.eventType === "subscription.refunded"
                                  ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300"
                                  : "bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300"
                            }`}
                          >
                            {ev.eventType === "subscription.renewed"
                              ? isAr
                                ? "تجديد"
                                : "Renewed"
                              : ev.eventType === "subscription.refunded"
                                ? isAr
                                  ? "استرداد"
                                  : "Refunded"
                                : isAr
                                  ? "تفعيل جديد"
                                  : "Activated"}
                          </span>
                          <span className="ms-1.5 text-slate-600 dark:text-slate-300">{ev.licenseType || ev.plan}</span>
                        </td>
                        <td className="py-3 font-extrabold text-slate-950 dark:text-white">
                          {ev.amount} {ev.currency}
                        </td>
                        <td className="py-3">
                          {ev.referralCode ? (() => {
                            const mk = lookupMarketer(ev.referralCode);
                            const isRen = ev.eventType === "subscription.renewed";
                            const appliedTeamRate = mk
                              ? isRen
                                ? mk.sponsorRenewalRate
                                : mk.sponsorRate
                              : 0;
                            const teamBonusActive = Boolean(
                              mk?.sponsorEligible && (!isRen || mk.sponsorApplyOnRenewals)
                            );
                            const estTeamSar =
                              teamBonusActive && mk?.sponsorCalculationBase === "SALE_AMOUNT" && ev.amount > 0
                                ? Number(((ev.amount * appliedTeamRate) / 100).toFixed(2))
                                : null;
                            return (
                              <div className="space-y-1">
                                <span className="inline-block rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 font-bold">
                                  {mk ? `${mk.fullName} (${ev.referralCode})` : ev.referralCode}
                                </span>
                                {mk?.sponsorName && (
                                  <div className="flex items-center gap-1 text-[10px]">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${
                                        teamBonusActive
                                          ? "bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300"
                                          : "bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                      }`}
                                    >
                                      <Crown className="h-2.5 w-2.5" />
                                      {teamBonusActive
                                        ? isAr
                                          ? `قائد الفريق: ${mk.sponsorName} (+${appliedTeamRate}%${estTeamSar ? ` ≈ ${estTeamSar} ${ev.currency}` : ""})`
                                          : `Leader: ${mk.sponsorName} (+${appliedTeamRate}%${estTeamSar ? ` ≈ ${estTeamSar} ${ev.currency}` : ""})`
                                        : isAr
                                          ? `فريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`
                                          : `Team: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })() : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3">
                          <span
                            className={`rounded-full px-2 py-0.5 font-bold ${
                              isDelivered
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                                : isFailed
                                  ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                            }`}
                          >
                            {ev.webhookStatus}
                          </span>
                          {ev.webhookLastError && (
                            <p className="text-[10px] text-red-500 mt-0.5 max-w-[200px] truncate" title={ev.webhookLastError}>
                              {ev.webhookLastError}
                            </p>
                          )}
                        </td>
                        <td className="py-3 text-slate-500 dark:text-slate-400">{formatDateTime(ev.createdAt, isAr)}</td>
                        <td className="py-3 text-end">
                          {!isDelivered && (
                            <button
                              type="button"
                              disabled={busyId === ev.id}
                              onClick={() => handleRetryWebhook(ev.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-white/15 px-2.5 py-1 font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {isAr ? "إعادة الإرسال" : "Retry"}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== MODAL 1: ACTIVATE / RENEW / UPGRADE ==================== */}
      {subModalLicense && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={submitSubscription}
            className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-2xl my-8"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-950 dark:text-white flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-purple-600 dark:text-cyan-400" />
                  {isAr ? `إدارة اشتراك: ${subModalLicense.restaurantName}` : `Manage Subscription: ${subModalLicense.restaurantName}`}
                </h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5" dir="ltr">
                  {subModalLicense.hubDeviceId || subModalLicense.id}
                </p>
              </div>
              <button type="button" onClick={() => setSubModalLicense(null)} className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Action Pills */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "activate", ar: "تفعيل جديد", en: "Activate" },
                  { id: "renew", ar: "تجديد (تمديد)", en: "Renew" },
                  { id: "upgrade", ar: "ترقية باقة", en: "Upgrade" },
                  { id: "extra_devices", ar: "إضافة أجهزة", en: "Add Devices" },
                  { id: "refund", ar: "استرداد / إلغاء", en: "Refund" },
                ] as const
              ).map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setSubForm((prev) => ({ ...prev, action: act.id }))}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-all ${
                    subForm.action === act.id
                      ? act.id === "refund"
                        ? "bg-red-600 text-white"
                        : "btn-brand-gradient text-white shadow"
                      : "border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-200"
                  }`}
                >
                  {isAr ? act.ar : act.en}
                </button>
              ))}
            </div>

            {/* Plan Presets (hidden for extra_devices / refund) */}
            {subForm.action !== "extra_devices" && subForm.action !== "refund" && (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? "اختر الباقة (يتم تعبئة السعر والخدمات تلقائياً)" : "Select Package Preset"}
                </label>
                <div className="grid gap-2 grid-cols-2 sm:grid-cols-3">
                  {[
                    { id: "monthly", ar: `شهري (${pricing.monthly} ر.س)`, en: `Monthly (${pricing.monthly} SAR)` },
                    { id: "yearly", ar: `سنوي (${pricing.yearly} ر.س)`, en: `Annual (${pricing.yearly} SAR)` },
                    { id: "lifetime-local", ar: `محلي مدى الحياة (${pricing.lifetimeLocal} ر.س)`, en: `Lifetime Local (${pricing.lifetimeLocal} SAR)` },
                    { id: "lifetime-cloud", ar: `دائم + سحابي (${pricing.lifetimeCloud} ر.س)`, en: `Lifetime Cloud (${pricing.lifetimeCloud} SAR)` },
                    { id: "annual-maintenance", ar: `صيانة سنوية (${pricing.annualMaintenance} ر.س)`, en: `Annual Maint (${pricing.annualMaintenance} SAR)` },
                    { id: "custom", ar: "مدة مخصصة (أيام)", en: "Custom Days" },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applySubPlanPreset(p.id)}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-bold text-start transition-all ${
                        subForm.plan === p.id
                          ? "border-purple-500 dark:border-cyan-400 bg-purple-50 dark:bg-cyan-500/15 text-purple-900 dark:text-cyan-200"
                          : "border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {isAr ? p.ar : p.en}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              {subForm.action === "extra_devices" ? (
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {isAr ? "عدد الأجهزة الإضافية" : "Extra Devices to Add"}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={subForm.extraDevices}
                    onChange={(e) => setSubForm({ ...subForm, extraDevices: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                  />
                </div>
              ) : (
                subForm.action !== "refund" && (
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      {isAr ? "حد الأجهزة المسموحة" : "Allowed Devices Limit"}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={subForm.deviceLimit}
                      onChange={(e) => setSubForm({ ...subForm, deviceLimit: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                    />
                  </div>
                )
              )}

              {subForm.plan === "custom" && subForm.action !== "extra_devices" && subForm.action !== "refund" && (
                <div>
                  <label className="block text-xs font-bold mb-1">{isAr ? "المدة بالأيام" : "Duration (Days)"}</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={subForm.durationDays}
                    onChange={(e) => setSubForm({ ...subForm, durationDays: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">
                  {isAr ? "المبلغ المدفوع (لحساب عمولة المسوق)" : "Paid Amount (for commission)"}
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={subForm.amount}
                    onChange={(e) => setSubForm({ ...subForm, amount: e.target.value })}
                    className="flex-1 rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                  />
                  <input
                    type="text"
                    value={subForm.currency}
                    onChange={(e) => setSubForm({ ...subForm, currency: e.target.value.toUpperCase() })}
                    className="w-20 rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-2.5 py-2 text-sm font-bold text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {isAr ? "كود المسوق (الإحالة)" : "Marketer Referral Code"}
                </label>
                <input
                  type="text"
                  disabled={Boolean(subModalLicense.referralCode)}
                  value={subForm.referralCode}
                  onChange={(e) => setSubForm({ ...subForm, referralCode: e.target.value })}
                  placeholder={isAr ? "اختياري إذا لم يكن مربوطاً بمسوق" : "Optional if unattributed"}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-mono disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "رقم الفاتورة / الحوالة (اختياري)" : "Invoice / Transfer Ref"}</label>
                <input
                  type="text"
                  value={subForm.invoiceId}
                  onChange={(e) => setSubForm({ ...subForm, invoiceId: e.target.value })}
                  placeholder="INV-2026-001"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "ملاحظات" : "Notes"}</label>
                <input
                  type="text"
                  value={subForm.notes}
                  onChange={(e) => setSubForm({ ...subForm, notes: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            {subForm.action !== "extra_devices" && subForm.action !== "refund" && (
              <div className="flex flex-wrap gap-5 text-xs font-bold">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subForm.lan}
                    onChange={(e) => setSubForm({ ...subForm, lan: e.target.checked })}
                    className="h-4 w-4 accent-purple-600"
                  />
                  <span>{isAr ? "تفعيل الشبكة المحلية (LAN)" : "Enable Local Network (LAN)"}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subForm.cloud}
                    onChange={(e) => setSubForm({ ...subForm, cloud: e.target.checked })}
                    className="h-4 w-4 accent-purple-600"
                  />
                  <span>{isAr ? "تفعيل المزامنة السحابية (Cloud)" : "Enable Cloud Sync"}</span>
                </label>
              </div>
            )}

            {(() => {
              const mk = lookupMarketer(subForm.referralCode);
              const amtNum = Number(subForm.amount || 0);
              const isRen = subForm.action === "renew";
              if (!mk) return null;
              const appliedTeamRate = isRen ? mk.sponsorRenewalRate : mk.sponsorRate;
              const teamBonusApplies = Boolean(
                subForm.action !== "refund" &&
                  mk.sponsorEligible &&
                  (!isRen || mk.sponsorApplyOnRenewals)
              );
              const estTeamBonus =
                teamBonusApplies && mk.sponsorCalculationBase === "SALE_AMOUNT" && amtNum > 0
                  ? Number(((amtNum * appliedTeamRate) / 100).toFixed(2))
                  : null;
              return (
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-500/25 px-4 py-2.5 text-xs space-y-1">
                  <p className="font-bold text-emerald-900 dark:text-emerald-300">
                    {isAr
                      ? `المسوق المباشر: ${mk.fullName} (${mk.code})`
                      : `Direct Marketer: ${mk.fullName} (${mk.code})`}
                  </p>
                  {mk.sponsorName && (
                    <p className="text-amber-900 dark:text-amber-300 font-semibold flex items-center gap-1.5 flex-wrap">
                      <Crown className="h-3.5 w-3.5 shrink-0" />
                      {teamBonusApplies
                        ? isAr
                          ? `قائد الفريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired}) — سيُحتسب له تلقائياً +${appliedTeamRate}%${estTeamBonus ? ` (${estTeamBonus} ${subForm.currency})` : ""}`
                          : `Team Leader: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired}) — auto bonus +${appliedTeamRate}%${estTeamBonus ? ` (${estTeamBonus} ${subForm.currency})` : ""}`
                        : isAr
                          ? `يتبع لفريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired} — بدون عمولة فريق حالياً)`
                          : `Team Sponsor: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired} — no team bonus active)`}
                    </p>
                  )}
                </div>
              );
            })()}

            <div className="rounded-xl bg-purple-50/70 dark:bg-cyan-500/10 border border-purple-200 dark:border-cyan-500/20 px-4 py-2.5 text-xs text-purple-950 dark:text-cyan-200">
              {isAr
                ? "سيتم توقيع الترخيص فوراً (Ed25519) وتحديث برنامج الكاشير خلال ثانيتين عبر SSE، واحتساب عمولة المسوق المباشر وعمولة قائد الفريق (إن كان مؤهلاً) تلقائياً."
                : "License will be Ed25519-signed immediately, pushed live via SSE, and both direct marketer & eligible team-leader commissions auto-calculated."}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSubModalLicense(null)}
                className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={busyId === subModalLicense.id}
                className={`rounded-xl px-5 py-2 text-xs font-bold text-white ${
                  subForm.action === "refund" ? "bg-red-600 hover:bg-red-700" : "btn-brand-gradient"
                }`}
              >
                {busyId === subModalLicense.id
                  ? isAr
                    ? "جاري التنفيذ..."
                    : "Applying..."
                  : isAr
                    ? "تنفيذ الآن"
                    : "Apply Now"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 2: CREATE NEW LICENSE ==================== */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={submitCreateRestaurant}
            className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-2xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? "إنشاء ترخيص مطعم جديد" : "Create New Restaurant License"}
              </h3>
              <button type="button" onClick={() => setShowCreateModal(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">{isAr ? "اسم المطعم *" : "Restaurant Name *"}</label>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">Device ID (Hub)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={createForm.hubDeviceId}
                  onChange={(e) => setCreateForm({ ...createForm, hubDeviceId: e.target.value })}
                  placeholder="HUB-XXXX-XXXX"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "رقم الجوال" : "Phone"}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={createForm.phone}
                  onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "البريد الإلكتروني" : "Email"}</label>
                <input
                  type="email"
                  dir="ltr"
                  value={createForm.ownerEmail}
                  onChange={(e) => setCreateForm({ ...createForm, ownerEmail: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "الباقة" : "Plan"}</label>
                <select
                  value={createForm.plan}
                  onChange={(e) => {
                    const p = e.target.value;
                    setCreateForm({
                      ...createForm,
                      plan: p,
                      status: p === "trial" ? "trial" : "active",
                      amount: p === "trial" ? "0" : String(defaultAmountForPlan(p)),
                      cloud: p !== "lifetime-local",
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                >
                  <option value="monthly">{isAr ? "شهري (30 يوم)" : "Monthly"}</option>
                  <option value="yearly">{isAr ? "سنوي (365 يوم)" : "Annual"}</option>
                  <option value="lifetime-local">{isAr ? "محلي مدى الحياة (LAN)" : "Lifetime Local"}</option>
                  <option value="lifetime-cloud">{isAr ? "دائم + سحابي" : "Lifetime + Cloud"}</option>
                  <option value="trial">{isAr ? "تجريبي (7 أيام)" : "7-Day Trial"}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "حد الأجهزة" : "Device Limit"}</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={createForm.deviceLimit}
                  onChange={(e) => setCreateForm({ ...createForm, deviceLimit: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "المبلغ (ر.س)" : "Amount (SAR)"}</label>
                <input
                  type="number"
                  min={0}
                  value={createForm.amount}
                  onChange={(e) => setCreateForm({ ...createForm, amount: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "كود المسوق (اختياري)" : "Referral Code"}</label>
                <input
                  type="text"
                  value={createForm.referralCode}
                  onChange={(e) => setCreateForm({ ...createForm, referralCode: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={busyId === "create"}
                className="rounded-xl btn-brand-gradient text-white px-5 py-2 text-xs font-bold"
              >
                {busyId === "create" ? "..." : isAr ? "إنشاء الترخيص" : "Create License"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 3: EDIT & TRANSFER HUB ==================== */}
      {editModalLicense && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-2xl my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? `تعديل بيانات: ${editModalLicense.restaurantName}` : `Edit: ${editModalLicense.restaurantName}`}
              </h3>
              <button type="button" onClick={() => setEditModalLicense(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={submitEditRestaurant} className="space-y-4">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">{isAr ? "اسم المطعم" : "Restaurant Name"}</label>
                  <input
                    type="text"
                    required
                    value={editForm.restaurantName}
                    onChange={(e) => setEditForm({ ...editForm, restaurantName: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{isAr ? "جوال المالك" : "Owner Phone"}</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{isAr ? "بريد المالك" : "Owner Email"}</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={editForm.ownerEmail}
                    onChange={(e) => setEditForm({ ...editForm, ownerEmail: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{isAr ? "حد الأجهزة" : "Device Limit"}</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={editForm.deviceLimit}
                    onChange={(e) => setEditForm({ ...editForm, deviceLimit: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{isAr ? "كود المسوق" : "Referral Code"}</label>
                  <input
                    type="text"
                    value={editForm.referralCode}
                    onChange={(e) => setEditForm({ ...editForm, referralCode: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">{isAr ? "ملاحظات" : "Notes"}</label>
                  <input
                    type="text"
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 text-xs font-bold">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.lan}
                    onChange={(e) => setEditForm({ ...editForm, lan: e.target.checked })}
                    className="h-4 w-4 accent-purple-600"
                  />
                  <span>LAN</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.cloud}
                    onChange={(e) => setEditForm({ ...editForm, cloud: e.target.checked })}
                    className="h-4 w-4 accent-purple-600"
                  />
                  <span>Cloud</span>
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={busyId === editModalLicense.id}
                  className="rounded-xl btn-brand-gradient text-white px-5 py-2 text-xs font-bold"
                >
                  {isAr ? "حفظ التعديلات" : "Save Changes"}
                </button>
              </div>
            </form>

            {/* Hub Device Transfer Box */}
            <div className="border-t border-slate-200 dark:border-white/10 pt-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                <ArrowRightLeft className="h-4 w-4" />
                <span>{isAr ? "نقل الجهاز الرئيسي (Hub Device Transfer)" : "Primary Hub Device Transfer"}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isAr
                  ? "في حال تلف كمبيوتر العميل الرئيسي أو تغييره، أدخل Device ID الجديد لنقل الترخيص وفصل الجهاز القديم فوراً."
                  : "If the owner replaced their primary PC, enter the new Device ID to transfer the license."}
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={editForm.newHubDeviceId}
                  onChange={(e) => setEditForm({ ...editForm, newHubDeviceId: e.target.value })}
                  placeholder={isAr ? "Device ID للجهاز الجديد" : "New Hub Device ID"}
                  className="flex-1 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-transparent px-3.5 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={!editForm.newHubDeviceId.trim() || busyId === editModalLicense.id}
                  onClick={handleTransferHub}
                  className="rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-bold"
                >
                  {isAr ? "نقل الآن" : "Transfer"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 4: APPROVE REQUEST ==================== */}
      {approveModalReq && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={submitApproveRequest}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-2xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? `اعتماد طلب: ${approveModalReq.restaurantName}` : `Approve: ${approveModalReq.restaurantName}`}
              </h3>
              <button type="button" onClick={() => setApproveModalReq(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              {approveModalReq.type !== "extra_devices" && (
                <div>
                  <label className="block text-xs font-bold mb-1">{isAr ? "الباقة" : "Plan"}</label>
                  <select
                    value={approveForm.plan}
                    onChange={(e) => {
                      const p = e.target.value;
                      setApproveForm({
                        ...approveForm,
                        plan: p,
                        amount: String(defaultAmountForPlan(p)),
                        cloud: p !== "lifetime-local",
                      });
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                  >
                    <option value="monthly">{isAr ? "شهري (30 يوم)" : "Monthly"}</option>
                    <option value="yearly">{isAr ? "سنوي (365 يوم)" : "Annual"}</option>
                    <option value="lifetime-local">{isAr ? "محلي مدى الحياة (LAN)" : "Lifetime Local"}</option>
                    <option value="lifetime-cloud">{isAr ? "دائم + سحابي" : "Lifetime + Cloud"}</option>
                    <option value="annual-maintenance">{isAr ? "صيانة سنوية" : "Annual Maintenance"}</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "إجمالي الأجهزة المسموحة" : "Allowed Devices"}</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={approveForm.allowedClients}
                  onChange={(e) => setApproveForm({ ...approveForm, allowedClients: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "المبلغ (ر.س)" : "Amount (SAR)"}</label>
                <input
                  type="number"
                  min={0}
                  value={approveForm.amount}
                  onChange={(e) => setApproveForm({ ...approveForm, amount: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "كود المسوق" : "Referral Code"}</label>
                <input
                  type="text"
                  value={approveForm.referralCode}
                  onChange={(e) => setApproveForm({ ...approveForm, referralCode: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm font-mono"
                />
              </div>
            </div>

            {(() => {
              const mk = lookupMarketer(approveForm.referralCode);
              if (!mk) return null;
              const amtNum = Number(approveForm.amount || 0);
              const estTeamBonus =
                mk.sponsorEligible && mk.sponsorCalculationBase === "SALE_AMOUNT" && amtNum > 0
                  ? Number(((amtNum * mk.sponsorRate) / 100).toFixed(2))
                  : null;
              return (
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-500/25 px-4 py-2.5 text-xs space-y-1">
                  <p className="font-bold text-emerald-900 dark:text-emerald-300">
                    {isAr
                      ? `المسوق المباشر: ${mk.fullName} (${mk.code})`
                      : `Direct Marketer: ${mk.fullName} (${mk.code})`}
                  </p>
                  {mk.sponsorName && (
                    <p className="text-amber-900 dark:text-amber-300 font-semibold flex items-center gap-1.5 flex-wrap">
                      <Crown className="h-3.5 w-3.5 shrink-0" />
                      {mk.sponsorEligible
                        ? isAr
                          ? `قائد الفريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired}) — عمولة فريق تلقائية +${mk.sponsorRate}%${estTeamBonus ? ` (${estTeamBonus} ${approveForm.currency})` : ""}`
                          : `Team Leader: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired}) — auto team bonus +${mk.sponsorRate}%${estTeamBonus ? ` (${estTeamBonus} ${approveForm.currency})` : ""}`
                        : isAr
                          ? `يتبع لفريق: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`
                          : `Team Sponsor: ${mk.sponsorName} (${mk.sponsorQualifiedCount}/${mk.sponsorMinRequired})`}
                    </p>
                  )}
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApproveModalReq(null)}
                className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={busyId === approveModalReq.id}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 text-xs font-bold"
              >
                {busyId === approveModalReq.id ? "..." : isAr ? "اعتماد وتفعيل الآن" : "Approve & Activate"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
