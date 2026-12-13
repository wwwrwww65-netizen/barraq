"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const WARM_ROUTES = [
  "",
  "/install",
  "/checkout",
  "/products",
  "/marketer",
  "/services",
  "/about",
  "/support",
  "/contact",
  "/articles",
  "/login",
];

export function NavigationProgress({ locale }: { locale: "ar" | "en" }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const trickleRef = useRef<number | null>(null);
  const hideRef = useRef<number | null>(null);
  const activeNavRef = useRef(false);
  const currentUrlRef = useRef("");

  const stopTimers = () => {
    if (trickleRef.current !== null) {
      window.clearInterval(trickleRef.current);
      trickleRef.current = null;
    }
    if (hideRef.current !== null) {
      window.clearTimeout(hideRef.current);
      hideRef.current = null;
    }
  };

  const completeBar = () => {
    if (!activeNavRef.current) return;
    activeNavRef.current = false;
    stopTimers();
    setProgress(100);
    hideRef.current = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 240);
  };

  const startBar = () => {
    stopTimers();
    activeNavRef.current = true;
    setVisible(true);
    setProgress(22);

    trickleRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) return prev;
        const step = prev < 55 ? 11 : prev < 78 ? 5 : 1.5;
        return Math.min(90, prev + step);
      });
    }, 110);

    // Safety fallback so bar never gets stuck
    hideRef.current = window.setTimeout(() => {
      completeBar();
    }, 8000);
  };

  // Complete progress immediately when route or query changes
  useEffect(() => {
    const query = searchParams?.toString();
    currentUrlRef.current = `${pathname || ""}${query ? `?${query}` : ""}`;
    completeBar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams]);

  // Background route pre-warmer: compiles & caches primary routes during browser idle time
  useEffect(() => {
    const timers: number[] = [];
    const baseTimer = window.setTimeout(() => {
      WARM_ROUTES.forEach((route, idx) => {
        const target = `/${locale}${route}`;
        if (target === pathname) return;
        const t = window.setTimeout(() => {
          try {
            router.prefetch(target);
          } catch {
            // ignore
          }
        }, idx * 140);
        timers.push(t);
      });
    }, 450);

    return () => {
      window.clearTimeout(baseTimer);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [locale, pathname, router]);

  // Global 0ms pointerdown prefetch + instant click progress trigger
  useEffect(() => {
    const resolveInternalHref = (target: EventTarget | null): string | null => {
      if (!(target instanceof Element)) return null;
      const anchor = target.closest("a");
      if (!anchor) return null;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return null;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return null;
      }

      try {
        const url = new URL(anchor.href, window.location.origin);
        if (url.origin !== window.location.origin) return null;
        if (url.pathname.startsWith("/api/")) return null;
        return `${url.pathname}${url.search}`;
      } catch {
        return null;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const nextUrl = resolveInternalHref(e.target);
      if (!nextUrl || nextUrl === currentUrlRef.current) return;
      try {
        router.prefetch(nextUrl);
      } catch {
        // ignore
      }
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const nextUrl = resolveInternalHref(e.target);
      if (!nextUrl || nextUrl === currentUrlRef.current) return;
      startBar();
    };

    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("click", onClick, { capture: true });

    return () => {
      stopTimers();
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("click", onClick, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  if (!visible) return null;

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      aria-label="Page loading progress"
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] overflow-hidden bg-transparent"
    >
      <div
        className="h-full origin-left transition-[width,opacity] duration-150 ease-out"
        style={{
          width: `${progress}%`,
          opacity: progress >= 100 ? 0 : 1,
          background: "linear-gradient(90deg, #d946ef 0%, #8b5cf6 50%, #00d4ff 100%)",
          boxShadow: "0 0 12px rgba(217, 70, 239, 0.75), 0 0 20px rgba(0, 212, 255, 0.65)",
        }}
      />
    </div>
  );
}
