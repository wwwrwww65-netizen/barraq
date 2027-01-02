"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

function generateShortId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${time}-${rand}`;
}

export function inferGeoFromTimezone(): { country: string; city: string } {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const parts = tz.split("/");
    const rawCity = parts.length > 1 ? parts[parts.length - 1].replace(/_/g, " ") : "";

    const cityMapAr: Record<string, { country: string; city: string }> = {
      Riyadh: { country: "SA", city: "Riyadh" },
      Aden: { country: "YE", city: "Aden / Sana'a" },
      Sanaa: { country: "YE", city: "Sana'a" },
      Dubai: { country: "AE", city: "Dubai" },
      Kuwait: { country: "KW", city: "Kuwait City" },
      Qatar: { country: "QA", city: "Doha" },
      Bahrain: { country: "BH", city: "Manama" },
      Muscat: { country: "OM", city: "Muscat" },
      Cairo: { country: "EG", city: "Cairo" },
      Amman: { country: "JO", city: "Amman" },
      Baghdad: { country: "IQ", city: "Baghdad" },
      Casablanca: { country: "MA", city: "Casablanca" },
      Algiers: { country: "DZ", city: "Algiers" },
      Tunis: { country: "TN", city: "Tunis" },
      Khartoum: { country: "SD", city: "Khartoum" },
      Beirut: { country: "LB", city: "Beirut" },
      Damascus: { country: "SY", city: "Damascus" },
      London: { country: "GB", city: "London" },
      Istanbul: { country: "TR", city: "Istanbul" },
    };

    for (const [key, val] of Object.entries(cityMapAr)) {
      if (tz.includes(key)) return val;
    }
    if (tz.startsWith("America/")) return { country: "US", city: rawCity };
    if (tz.startsWith("Europe/")) return { country: "EU", city: rawCity };
    if (rawCity) return { country: "", city: rawCity };
  } catch {
    // ignore
  }
  return { country: "", city: "" };
}

export function trackConversionEvent(
  eventType:
    | "APP_DOWNLOAD"
    | "WHATSAPP_CLICK"
    | "PHONE_CLICK"
    | "EMAIL_CLICK"
    | "PLAN_SELECT"
    | "CHECKOUT_SUBMIT"
    | "CONTACT_SUBMIT"
    | "MARKETER_GOOGLE_CLICK",
  targetLabel = "",
  targetMeta = ""
) {
  try {
    if (typeof window === "undefined") return;
    if (window.location.pathname.includes("/admin")) return;

    const visitorId = localStorage.getItem("ms_vid") || "";
    const sessionId = sessionStorage.getItem("ms_sid") || "";
    const sp = new URLSearchParams(window.location.search);

    const geo = inferGeoFromTimezone();
    const payload = JSON.stringify({
      mode: "conversion",
      eventType,
      visitorId,
      sessionId,
      path: window.location.pathname,
      locale: window.location.pathname.startsWith("/en") ? "en" : "ar",
      referrer: document.referrer || "",
      utmSource: sp.get("utm_source") || "",
      utmCampaign: sp.get("utm_campaign") || "",
      referralCode: sp.get("ref") || "",
      countryHint: geo.country,
      cityHint: geo.city,
      targetLabel,
      targetMeta,
    });

    if (eventType === "APP_DOWNLOAD") {
      const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({
        event: "system_download",
        event_category: "download",
        event_label: targetLabel || "تحميل النظام الآن",
        download_url: targetMeta || "",
        page_path: window.location.pathname,
      });
      if (typeof w.gtag === "function") {
        w.gtag("event", "system_download", {
          event_category: "download",
          event_label: targetLabel || "تحميل النظام الآن",
          download_url: targetMeta || "",
        });
      }
    }

    if (typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon("/api/public/analytics/track", blob);
    } else {
      fetch("/api/public/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

/**
 * Ultra-lightweight, zero-blocking visitor & conversion analytics tracker.
 * Automatically tracks pageviews, scroll depth, button clicks, downloads, WhatsApp/Phone/Email clicks, and plan selections.
 */
export function AnalyticsTracker({ locale }: { locale: "ar" | "en" }) {
  const pathname = usePathname();

  const eventIdRef = useRef<string | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const maxScrollRef = useRef<number>(0);
  const clicksRef = useRef<number>(0);
  const lastActionRef = useRef<string>("");

  const sendEngagementFlush = () => {
    const eventId = eventIdRef.current;
    if (!eventId) return;

    const durationSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    const payload = JSON.stringify({
      mode: "update",
      eventId,
      durationSec,
      maxScrollPct: maxScrollRef.current,
      clickCount: clicksRef.current,
      lastAction: lastActionRef.current,
    });

    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon("/api/public/analytics/track", blob);
      } else {
        fetch("/api/public/analytics/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!pathname || pathname.includes("/admin")) return;

    if (eventIdRef.current) {
      sendEngagementFlush();
      eventIdRef.current = null;
    }

    startTimeRef.current = Date.now();
    maxScrollRef.current = 0;
    clicksRef.current = 0;
    lastActionRef.current = "";

    let cancelled = false;

    const recordPageview = () => {
      if (cancelled) return;
      try {
        let visitorId = localStorage.getItem("ms_vid") || "";
        let isNewVisitor = false;
        if (!visitorId) {
          visitorId = generateShortId();
          localStorage.setItem("ms_vid", visitorId);
          isNewVisitor = true;
        }

        const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
        const now = Date.now();
        const lastActive = Number(sessionStorage.getItem("ms_s_last") || "0");
        let sessionId = sessionStorage.getItem("ms_sid") || "";
        let isEntry = false;

        if (!sessionId || now - lastActive > SESSION_TIMEOUT_MS) {
          sessionId = generateShortId();
          sessionStorage.setItem("ms_sid", sessionId);
          isEntry = true;
        }
        sessionStorage.setItem("ms_s_last", String(now));

        const sp = new URLSearchParams(window.location.search);
        const qs = sp.toString();
        const fullPath = `${pathname}${qs ? `?${qs}` : ""}`;

        const utmSource = sp.get("utm_source") || "";
        const utmMedium = sp.get("utm_medium") || "";
        const utmCampaign = sp.get("utm_campaign") || "";
        const referralCode =
          sp.get("ref") ||
          (pathname.startsWith("/ref/") ? pathname.split("/")[2] || "" : "");

        const geo = inferGeoFromTimezone();
        fetch("/api/public/analytics/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "pageview",
            visitorId,
            sessionId,
            path: pathname,
            fullPath,
            pageTitle: document.title || "",
            locale,
            referrer: document.referrer || "",
            utmSource,
            utmMedium,
            utmCampaign,
            referralCode,
            screenRes: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
            language: navigator.language || locale,
            countryHint: geo.country,
            cityHint: geo.city,
            isNewVisitor,
            isEntry,
          }),
          keepalive: true,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!cancelled && data?.eventId) {
              eventIdRef.current = data.eventId;
            }
          })
          .catch(() => {});
      } catch {
        // ignore storage restrictions
      }
    };

    const timer = window.setTimeout(recordPageview, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, locale]);

  // Passive scroll, click, automatic conversion detection & heartbeat listeners
  useEffect(() => {
    if (!pathname || pathname.includes("/admin")) return;

    const computeScroll = () => {
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, Math.round((scrollTop / scrollable) * 100)));
      if (pct > maxScrollRef.current) {
        maxScrollRef.current = pct;
      }
    };

    const onClick = (e: MouseEvent) => {
      clicksRef.current += 1;
      if (!(e.target instanceof Element)) return;

      const clickable = e.target.closest("a, button");
      if (!clickable) return;

      const txt = (
        clickable.getAttribute("aria-label") ||
        clickable.textContent ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 70);
      if (txt) lastActionRef.current = txt;

      // Auto-detect high-value business actions across the entire website
      const anchor = e.target.closest("a");
      if (anchor) {
        const href = anchor.getAttribute("href") || "";
        const lowerHref = href.toLowerCase();

        // 1. Software Download Clicks (.exe / .zip / .msi / download attribute / /downloads/)
        if (
          anchor.hasAttribute("download") ||
          anchor.dataset.analyticsDownload === "1" ||
          lowerHref.includes("/downloads/") ||
          /\.(exe|msi|zip|dmg|apk)(\?|$)/i.test(lowerHref)
        ) {
          trackConversionEvent("APP_DOWNLOAD", txt || "Download MISTER SMART", href);
          return;
        }

        // 2. Pricing Plan Selection -> Checkout
        if (lowerHref.includes("/checkout?plan=")) {
          const planMatch = href.split("plan=")[1]?.split("&")[0] || "";
          trackConversionEvent("PLAN_SELECT", txt || planMatch, planMatch);
          return;
        }

        // 3. Google Verification Click on Marketer Portal
        if (lowerHref.startsWith("/api/auth/google")) {
          trackConversionEvent("MARKETER_GOOGLE_CLICK", txt || "Google Auth", href);
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        sendEngagementFlush();
      }
    };

    computeScroll();
    window.addEventListener("scroll", computeScroll, { passive: true });
    document.addEventListener("click", onClick, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", sendEngagementFlush);

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible" && eventIdRef.current) {
        sessionStorage.setItem("ms_s_last", String(Date.now()));
        sendEngagementFlush();
      }
    }, 20000);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener("scroll", computeScroll);
      document.removeEventListener("click", onClick, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", sendEngagementFlush);
      sendEngagementFlush();
    };
  }, [pathname]);

  return null;
}
