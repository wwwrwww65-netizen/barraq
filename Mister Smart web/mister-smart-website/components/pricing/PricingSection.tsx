"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { InstantLink } from "@/components/ui/InstantLink";
import {
  DEFAULT_PRICING_USD,
  formatUsd,
  type EditablePricing,
} from "@/lib/currency";
import { PRICING_PLANS } from "@/lib/data/mister-smart-catalog";

export function PricingSection({
  locale,
  initialPricing,
}: {
  locale: "ar" | "en";
  initialPricing?: EditablePricing;
}) {
  const isAr = locale === "ar";
  const [pricing, setPricing] = useState<EditablePricing>(initialPricing || DEFAULT_PRICING_USD);

  useEffect(() => {
    if (initialPricing) {
      setPricing(initialPricing);
      return;
    }
    fetch("/api/public/pricing")
      .then((r) => r.json())
      .then((data) => {
        if (data?.pricing) setPricing(data.pricing);
      })
      .catch(() => {});
  }, [initialPricing]);

  const priceByPlanId: Record<string, number> = {
    monthly: pricing.monthly,
    yearly: pricing.yearly,
    "lifetime-local": pricing.lifetimeLocal,
    "lifetime-cloud": pricing.lifetimeCloud,
  };

  const annualSavings = Math.max(0, Math.round(pricing.monthly * 12 - pricing.yearly));
  const maintDisplay = formatUsd(pricing.annualMaintenance);

  return (
    <section id="pricing" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20">
      <div className="text-center max-w-3xl mx-auto mb-10">
        <span className="inline-block rounded-full bg-sky-100 dark:bg-sky-900/40 text-brand-blue dark:text-sky-300 px-3 py-1 text-xs font-semibold mb-3">
          {isAr ? "باقات مرنة بالدولار الأمريكي (USD) + تجربة مجانية 7 أيام" : "Flexible Plans in USD + 7-Day Free Trial"}
        </span>
        <h2 className="text-3xl font-extrabold">
          {isAr ? "باقات نظام مستر سمارت (MISTER SMART)" : "MISTER SMART Pricing Plans"}
        </h2>
        <p className="mt-3 text-slate-600 dark:text-slate-400">
          {isAr
            ? "كل المميزات والوحدات مفتوحة بالكامل في جميع الباقات دون أي قيود أو رسوم خفية."
            : "Every single feature and module is unlocked across all plans with zero hidden limits."}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {PRICING_PLANS.map((plan) => {
          const usdPrice = priceByPlanId[plan.id] ?? 0;
          const displayPrice = formatUsd(usdPrice);

          const dynamicBadge =
            plan.id === "yearly" && annualSavings > 0
              ? isAr
                ? `وفر $${formatUsd(annualSavings)}`
                : `Save $${formatUsd(annualSavings)}`
              : isAr
                ? plan.badgeAr
                : plan.badgeEn;

          const periodText =
            plan.id === "lifetime-cloud"
              ? isAr
                ? `مدى الحياة + $${maintDisplay}/سنوياً صيانة ودعم`
                : `Lifetime + $${maintDisplay}/yr maintenance & support`
              : isAr
                ? plan.periodAr
                : plan.periodEn;

          const features = (isAr ? plan.featuresAr : plan.featuresEn).map((feat) =>
            plan.id === "lifetime-cloud" ? feat.replace(/\$30/g, `$${maintDisplay}`) : feat
          );

          return (
            <div
              key={plan.id}
              className={`rounded-2xl p-6 flex flex-col justify-between border transition-all duration-200 ${
                plan.highlighted
                  ? "border-fuchsia-500/60 bg-[#0B1026] text-white shadow-2xl shadow-purple-500/20 ring-2 ring-cyan-400/40"
                  : "border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] hover:border-cyan-400/50"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h3 className={`font-bold text-lg ${plan.highlighted ? "text-white" : "text-slate-900 dark:text-white"}`}>
                    {isAr ? plan.nameAr : plan.nameEn}
                  </h3>
                  {dynamicBadge && (
                    <span className="rounded-full bg-cyan-400 text-slate-950 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                      {dynamicBadge}
                    </span>
                  )}
                </div>
                <div className="mb-4">
                  <div className="inline-flex items-baseline gap-1.5" dir="ltr">
                    <span className={`text-4xl font-extrabold ${plan.highlighted ? "text-white" : "text-slate-950 dark:text-white"}`}>
                      ${displayPrice}
                    </span>
                    <span className={`text-sm font-semibold ${plan.highlighted ? "text-cyan-200" : "text-slate-700 dark:text-slate-200"}`}>
                      USD
                    </span>
                  </div>
                  <p className={`text-xs mt-1 ${plan.highlighted ? "text-cyan-100" : "text-slate-600 dark:text-slate-300"}`}>
                    {periodText}
                  </p>
                </div>
                <ul className="space-y-2.5 text-sm mb-6">
                  {features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 mt-0.5 ${plan.highlighted ? "text-cyan-300" : "text-emerald-600 dark:text-emerald-400"}`}
                      />
                      <span className={plan.highlighted ? "text-slate-100" : "text-slate-700 dark:text-slate-200"}>
                        {feat}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <InstantLink
                href={`/${locale}/checkout?plan=${plan.id}`}
                prefetch={true}
                pendingLabel={isAr ? "جاري الفتح..." : "Opening..."}
                className={`block text-center rounded-xl py-2.5 text-sm font-semibold transition-all ${
                  plan.highlighted
                    ? "btn-brand-gradient text-white shadow-lg shadow-purple-500/30"
                    : "bg-brand-navy dark:bg-white/10 hover:bg-brand-blue dark:hover:bg-cyan-500/20 text-white"
                }`}
              >
                {isAr ? "اطلب هذه الباقة الآن" : "Order This Plan"}
              </InstantLink>
            </div>
          );
        })}
      </div>
    </section>
  );
}
