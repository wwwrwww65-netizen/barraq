import Image from "next/image";

interface BrandLogoProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
}

/**
 * Serves optimized AVIF/WebP logos via Next.js Image Optimization for local /brand/ assets
 * (shrinking 2MB source PNGs to ~10-25KB automatically), while safely supporting external URLs.
 */
export function BrandLogo({
  src,
  alt,
  width,
  height,
  className = "",
  priority = false,
}: BrandLogoProps) {
  const safeSrc = (src || "/brand/logo.png?v=2").trim();
  const isLocalOptimizable = safeSrc.startsWith("/brand/") && !safeSrc.toLowerCase().endsWith(".svg");

  if (isLocalOptimizable) {
    return (
      <Image
        src={safeSrc}
        alt={alt}
        width={width}
        height={height}
        quality={85}
        priority={priority}
        className={className}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={safeSrc}
      alt={alt}
      width={width}
      height={height}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={className}
    />
  );
}
