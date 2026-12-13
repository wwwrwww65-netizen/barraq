"use client";

import { usePathname } from "next/navigation";

export function ConditionalFooter({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname?.includes("/admin")) return null;
  return <div className="relative z-10">{children}</div>;
}
