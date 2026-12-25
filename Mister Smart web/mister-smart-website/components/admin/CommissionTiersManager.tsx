"use client";

import { useEffect, useState } from "react";
import { Award, Percent, Save, CheckCircle2, Crown } from "lucide-react";
import {
  DEFAULT_SUB_AFFILIATE_CONFIG,
  getSubAffiliateRenewalRate,
  getTierRenewalValue,
  type MarketerTiersConfig,
  type MarketerTier,
  type SubAffiliateCalculationBase,
  type SubAffiliateConfig,
} from "@/lib/commissions-config";

export function CommissionTiersManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [config, setConfig] = useState<MarketerTiersConfig | null>(null);
  const [activeTierId, setActiveTierId] = useState<string>("bronze");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/admin/commissions")
      .then((r) => r.json())
      .then((data) => {
        if (data?.config) {
          setConfig(data.config);
          if (data.config.tiers?.[0]?.id) {
            setActiveTierId(data.config.tiers[0].id);
          }
        }
      })
      .catch(() => {});
  }, []);

  if (!config) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 text-sm text-slate-600 dark:text-slate-300">
        {isAr ? "جاري تحميل إعدادات الشرائح والعمولات..." : "Loading commission tiers..."}
      </div>
    );
  }

  const activeTier = config.tiers.find((t) => t.id === activeTierId) || config.tiers[0];
  const subCfg: SubAffiliateConfig = config.subAffiliate || DEFAULT_SUB_AFFILIATE_CONFIG;

  function updateTier(id: string, patch: Partial<MarketerTier>) {
    if (!config) return;
    setConfig({
      ...config,
      tiers: config.tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
    setStatus("idle");
  }

  function updateSubAffiliate(patch: Partial<SubAffiliateConfig>) {
    if (!config) return;
    setConfig({
      ...config,
      subAffiliate: {
        ...subCfg,
        ...patch,
      },
    });
    setStatus("idle");
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setStatus("saving");
    try {
      const res = await fetch("/api/admin/commissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      if (!res.ok) throw new Error();
      const savedData = await res.json().catch(() => null);
      if (savedData?.config) {
        setConfig(savedData.config);
      }
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Global Referral Rules */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Percent className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {isAr ? "إعدادات نظام الإحالة العامة" : "Global Referral System Rules"}
          </h2>
        </div>

          <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "سياسة الإسناد" : "Attribution Policy"}
            </label>
            <select
              value={config.attributionPolicy}
              onChange={(e) =>
                setConfig({ ...config, attributionPolicy: e.target.value as "LAST_TOUCH" | "FIRST_TOUCH" })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm font-medium"
            >
              <option value="LAST_TOUCH">{isAr ? "آخر إحالة (Last Touch)" : "Last Touch"}</option>
              <option value="FIRST_TOUCH">{isAr ? "أول إحالة (First Touch)" : "First Touch"}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "مدة حفظ الإحالة (بالأيام)" : "Referral Cookie Duration (Days)"}
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={config.cookieDays}
              onChange={(e) => setConfig({ ...config, cookieDays: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-semibold text-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "الحد الأدنى للسحب (ر.س)" : "Minimum Withdrawal (SAR)"}
            </label>
            <input
              type="number"
              min={0}
              value={config.minWithdrawalSar}
              onChange={(e) => setConfig({ ...config, minWithdrawalSar: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-semibold text-slate-950 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Tier-2 Sub-Affiliate Team Leader Commission Settings */}
      <div className="rounded-2xl border border-amber-300/70 dark:border-amber-400/30 bg-white dark:bg-[#0B1026] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr
                  ? "نظام فريق المسوقين والعمولة الفرعية (المستوى الثاني — Tier-2)"
                  : "Marketer Team & Sub-Affiliate Override (Tier-2)"}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {isAr
                  ? "احتساب عمولة إضافية تلقائياً للمسوق القائد عند إضافته عدداً محدداً من المسوقين، دون خصم أي مبلغ من المسوق الفرعي."
                  : "Automatically award a separate team override bonus when a marketer recruits the minimum threshold of active marketers."}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-xl border border-amber-300/70 dark:border-amber-400/30 bg-amber-50/70 dark:bg-amber-500/10 px-3.5 py-2 text-xs font-extrabold text-amber-900 dark:text-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={subCfg.enabled}
              onChange={(e) => updateSubAffiliate({ enabled: e.target.checked })}
              className="h-4 w-4 accent-amber-600"
            />
            <span>{isAr ? "تفعيل عمولة فريق المسوقين" : "Enable Sub-Affiliate Program"}</span>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "الحد الأدنى لعدد المسوقين لتفعيل العمولة" : "Min Active Marketers to Unlock"}
            </label>
            <input
              type="number"
              min={1}
              max={500}
              value={subCfg.minActiveMarketers}
              onChange={(e) => updateSubAffiliate({ minActiveMarketers: Math.max(1, Number(e.target.value)) })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "نسبة عمولة التفعيل لقائد الفريق (%)" : "Team Leader Activation Rate (%)"}
            </label>
            <input
              type="number"
              min={0}
              max={50}
              step="0.5"
              value={subCfg.commissionRate}
              onChange={(e) => {
                const nextRate = Number(e.target.value);
                const curRen = getSubAffiliateRenewalRate(subCfg);
                const keepEqual = subCfg.renewalRate === undefined || curRen === subCfg.commissionRate;
                updateSubAffiliate(
                  keepEqual ? { commissionRate: nextRate, renewalRate: nextRate } : { commissionRate: nextRate }
                );
              }}
              className="w-full rounded-xl border border-amber-300 dark:border-amber-400/40 bg-transparent px-3.5 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "أساس احتساب العمولة" : "Commission Calculation Base"}
            </label>
            <select
              value={subCfg.calculationBase}
              onChange={(e) =>
                updateSubAffiliate({ calculationBase: e.target.value as SubAffiliateCalculationBase })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm font-medium"
            >
              <option value="SALE_AMOUNT">
                {isAr ? "نسبة من قيمة الاشتراك المباع (الموصى به)" : "% of Subscription Sale Amount (Recommended)"}
              </option>
              <option value="SUB_COMMISSION">
                {isAr ? "نسبة من عمولة المسوق الفرعي" : "% of Sub-Marketer Commission"}
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "شرط احتساب المسوق الفرعي ضمن العدد" : "Sub-Marketer Qualification Rule"}
            </label>
            <select
              value={subCfg.requireSubConversion ? "WITH_SALE" : "ACTIVE_ONLY"}
              onChange={(e) => updateSubAffiliate({ requireSubConversion: e.target.value === "WITH_SALE" })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm font-medium"
            >
              <option value="ACTIVE_ONLY">
                {isAr ? "بمجرد اعتماده وتفعيله من الإدارة (ACTIVE)" : "Upon Admin Approval (ACTIVE)"}
              </option>
              <option value="WITH_SALE">
                {isAr ? "نشط + أنجز مبيعة واحدة مؤكدة على الأقل" : "ACTIVE + At Least 1 Confirmed Sale"}
              </option>
            </select>
          </div>

          <div className="flex flex-col justify-center">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={subCfg.applyOnRenewals}
                onChange={(e) => updateSubAffiliate({ applyOnRenewals: e.target.checked })}
                className="h-4 w-4 accent-purple-600"
              />
              <span>{isAr ? "شمول تجديدات الاشتراكات أيضاً" : "Include Recurring Renewals"}</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "نسبة عمولة التجديد لفريق المسوقين (%)" : "Team Leader Renewal Rate (%)"}
            </label>
            <input
              type="number"
              min={0}
              max={50}
              step="0.5"
              disabled={!subCfg.applyOnRenewals}
              value={getSubAffiliateRenewalRate(subCfg)}
              onChange={(e) => updateSubAffiliate({ renewalRate: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-bold text-slate-950 dark:text-white disabled:opacity-40"
            />
          </div>
        </div>

        {/* Live Calculation Preview */}
        {(() => {
          const sampleSale = 1000;
          const sampleSubDirect = 100; // 10%
          const sampleBase = subCfg.calculationBase === "SUB_COMMISSION" ? sampleSubDirect : sampleSale;
          const sampleLeaderBonus = Number(((sampleBase * subCfg.commissionRate) / 100).toFixed(2));
          return (
            <div className="rounded-xl bg-amber-50/70 dark:bg-white/5 border border-amber-200/70 dark:border-white/10 px-4 py-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <strong className="text-amber-900 dark:text-amber-300">
                {isAr ? "معاينة حسابية فورية: " : "Live Calculation Preview: "}
              </strong>
              {!subCfg.enabled
                ? isAr
                  ? "النظام موقوف حالياً — لن تُحتسب عمولات فريق حتى إعادة تفعيل خيار «تفعيل عمولة فريق المسوقين» أعلاه."
                  : "Currently disabled — no team override commissions will be awarded until re-enabled above."
                : isAr
                  ? `عندما يبيع أحد المسوقين في فريقك اشتراكاً بقيمة 1,000 ر.س (وعمولته 10% = 100 ر.س) بعد بلوغ ${subCfg.minActiveMarketers} مسوقين مؤهلين: يأخذ المسوق الفرعي 100 ر.س كاملة، ويحصل قائد الفريق تلقائياً على ${sampleLeaderBonus} ر.س (${subCfg.commissionRate}%).`
                  : `When a sub-marketer sells a 1,000 SAR subscription (10% = 100 SAR) after reaching ${subCfg.minActiveMarketers} qualified marketers: the sub-marketer keeps all 100 SAR, and the team leader automatically earns ${sampleLeaderBonus} SAR (${subCfg.commissionRate}%).`}
            </div>
          );
        })()}
      </div>

      {/* Interactive Tier Tabs */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-6">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {isAr ? "شرائح المسوقين وتحديد نسب العمولة" : "Marketer Tiers & Commission Rates"}
          </h2>
        </div>

        {/* Active Tabs Bar */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-white/10 pb-3">
          {config.tiers.map((tier) => {
            const isSelected = tier.id === activeTier.id;
            return (
              <button
                key={tier.id}
                type="button"
                onClick={() => setActiveTierId(tier.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all ${
                  isSelected
                    ? "btn-brand-gradient text-white shadow-md shadow-purple-500/25"
                    : "border border-slate-200 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                }`}
              >
                <span>{isAr ? tier.nameAr : tier.nameEn}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    isSelected ? "bg-white/20 text-white" : "bg-purple-100 dark:bg-cyan-500/20 text-purple-900 dark:text-cyan-300"
                  }`}
                >
                  {tier.value}
                  {tier.type === "PERCENTAGE" ? "%" : isAr ? " ر.س" : " SAR"}
                  {getTierRenewalValue(tier) !== tier.value && (
                    <>
                      {" / "}
                      {isAr ? "تجديد " : "Ren "}
                      {getTierRenewalValue(tier)}
                      {tier.type === "PERCENTAGE" ? "%" : isAr ? " ر.س" : " SAR"}
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Tier Editor */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? activeTier.nameAr : activeTier.nameEn}
            </h3>
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={activeTier.isActive}
                onChange={(e) => updateTier(activeTier.id, { isActive: e.target.checked })}
                className="h-4 w-4 accent-purple-600"
              />
              <span>{isAr ? "تفعيل هذه الشريحة" : "Tier Active"}</span>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "نوع العمولة" : "Commission Type"}
              </label>
              <select
                value={activeTier.type}
                onChange={(e) => updateTier(activeTier.id, { type: e.target.value as "PERCENTAGE" | "FIXED" })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm font-medium"
              >
                <option value="PERCENTAGE">{isAr ? "نسبة مئوية (%)" : "Percentage (%)"}</option>
                <option value="FIXED">{isAr ? "مبلغ ثابت (ر.س)" : "Fixed Amount (SAR)"}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {activeTier.type === "PERCENTAGE"
                  ? isAr
                    ? "نسبة التفعيل الأول (%)"
                    : "First Activation Rate (%)"
                  : isAr
                    ? "عمولة التفعيل الأول (ر.س)"
                    : "First Activation Amount (SAR)"}
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={activeTier.value}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  const currentRenewal = getTierRenewalValue(activeTier);
                  const keepEqual = activeTier.renewalValue === undefined || currentRenewal === activeTier.value;
                  updateTier(activeTier.id, keepEqual ? { value: nextVal, renewalValue: nextVal } : { value: nextVal });
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {activeTier.type === "PERCENTAGE"
                  ? isAr
                    ? "نسبة عمولة التجديد (%)"
                    : "Renewal Commission Rate (%)"
                  : isAr
                    ? "عمولة التجديد (ر.س)"
                    : "Renewal Commission Amount (SAR)"}
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={getTierRenewalValue(activeTier)}
                onChange={(e) => updateTier(activeTier.id, { renewalValue: Number(e.target.value) })}
                className="w-full rounded-xl border border-purple-300 dark:border-cyan-400/40 bg-transparent px-3.5 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {isAr
                  ? "تُحتسب تلقائياً في كل تجديد للمطعم (افتراضياً مساوية لنسبة التفعيل)."
                  : "Applied automatically on every subscription renewal (defaults equal to activation)."}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "الحد الأدنى للتحويلات المؤكدة" : "Min Verified Conversions"}
              </label>
              <input
                type="number"
                min={0}
                value={activeTier.minConversions}
                onChange={(e) => updateTier(activeTier.id, { minConversions: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "وصف ومزايا الشريحة" : "Tier Description & Perks"}
            </label>
            <textarea
              rows={2}
              value={isAr ? activeTier.perksAr : activeTier.perksEn}
              onChange={(e) =>
                updateTier(activeTier.id, isAr ? { perksAr: e.target.value } : { perksEn: e.target.value })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-white/10">
          <button
            type="submit"
            disabled={status === "saving"}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {status === "saving" ? (isAr ? "جاري الحفظ..." : "Saving...") : isAr ? "حفظ الشرائح والنسب" : "Save Tiers & Rates"}
          </button>

          {status === "saved" && (
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              {isAr ? "تم حفظ نسب الشرائح بنجاح." : "Tiers and rates saved."}
            </span>
          )}
          {status === "error" && (
            <span className="text-sm font-semibold text-red-600">
              {isAr ? "تعذر حفظ الإعدادات." : "Failed to save settings."}
            </span>
          )}
        </div>
      </div>
    </form>
  );
}
