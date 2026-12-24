"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";

interface InstantLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  prefetch?: boolean;
  pendingLabel?: string;
  showSpinner?: boolean;
  children: React.ReactNode;
}

/**
 * Lightning-fast Next.js Link wrapper with:
 * - Full SSR compatibility (never calls useSearchParams during render, preventing CSR bailout)
 * - Immediate `prefetch={true}`
 * - 0ms tactile loading spinner & active state on click
 * - Non-blocking `useTransition` router push fallback for query-string links (like `/checkout?plan=...`)
 */
export function InstantLink({
  href,
  prefetch = true,
  pendingLabel,
  showSpinner = true,
  className = "",
  onClick,
  children,
  ...rest
}: InstantLinkProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [clicked, setClicked] = useState(false);

  const busy = clicked || isPending;

  useEffect(() => {
    setClicked(false);
  }, [pathname]);

  // Safety auto-reset in case navigation was cancelled or same URL
  useEffect(() => {
    if (!clicked) return;
    const t = window.setTimeout(() => setClicked(false), 6000);
    return () => window.clearTimeout(t);
  }, [clicked]);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

    const currentSearch = typeof window !== "undefined" ? window.location.search : "";
    const currentFull = `${pathname || ""}${currentSearch}`;
    if (href === currentFull || href.startsWith("#")) return;

    e.preventDefault();
    setClicked(true);
    startTransition(() => {
      router.push(href);
    });
  };

  return (
    <Link
      href={href}
      prefetch={prefetch}
      onClick={handleClick}
      aria-busy={busy || undefined}
      className={`active:scale-[0.98] ${busy ? "opacity-90 pointer-events-none" : ""} ${className}`}
      {...rest}
    >
      {busy && showSpinner ? (
        <span className="inline-flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>{pendingLabel ?? children}</span>
        </span>
      ) : (
        children
      )}
    </Link>
  );
}
