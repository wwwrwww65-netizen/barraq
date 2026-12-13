"use client";

import { useEffect, useState } from "react";
import { Wallet, CheckCircle2, XCircle, Banknote } from "lucide-react";

interface AdminWithdrawal {
  id: string;
  marketerName: string;
  marketerEmail: string;
  amount: string;
  currency: string;
  paymentMethod: string;
  paymentDetail: string;
  status: string;
  reviewNote: string;
  createdAt: string;
}

export function WithdrawalsManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [items, setItems] = useState<AdminWithdrawal[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/withdrawals");
      if (res.ok) {
        const d = await res.json();
        setItems(d.withdrawals || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function updateStatus(id: string, status: "APPROVED" | "PAID" | "REJECTED") {
    await fetch("/api/admin/withdrawals", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    load();
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Wallet className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
        <h2 className="text-lg font-bold text-slate-950 dark:text-white">
          {isAr ? "إدارة طلبات سحب الأرباح" : "Marketer Withdrawal Requests"}
        </h2>
      </div>

      {loading ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">{isAr ? "جاري التحميل..." : "Loading..."}</p>
      ) : !items.length ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {isAr ? "لا توجد طلبات سحب حالياً." : "No withdrawal requests yet."}
        </p>
      ) : (
        <div className="space-y-3">
          {items.map((w) => (
            <div
              key={w.id}
              className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <p className="font-bold text-slate-950 dark:text-white">
                  {w.marketerName} — <span className="text-purple-700 dark:text-cyan-400">{w.amount} {w.currency}</span>
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {w.paymentMethod}: {w.paymentDetail} • {w.status}
                </p>
              </div>
              {w.status !== "PAID" && w.status !== "REJECTED" && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => updateStatus(w.id, "APPROVED")}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isAr ? "اعتماد" : "Approve"}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStatus(w.id, "PAID")}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <Banknote className="h-3.5 w-3.5" />
                    {isAr ? "تم الدفع" : "Mark Paid"}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStatus(w.id, "REJECTED")}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {isAr ? "رفض" : "Reject"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
