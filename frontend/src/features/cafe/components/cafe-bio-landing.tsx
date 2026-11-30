"use client";

import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  ArrowLeft,
  Clock,
  Coffee,
  MapPin,
  Phone,
} from "lucide-react";
import Link from "next/link";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { CafeThemeToggle } from "@/features/cafe/components/cafe-theme-toggle";
import type {
  CafeSiteConfig,
  MenuItemOut,
  PublicMenuBundleOut,
} from "@/features/cafe/types";
import { api, formatPersianError } from "@/shared/lib/api-client";
import {
  buildNavigationLinks,
  formatToman,
  resolveMediaUrl,
  toPersianDigits,
} from "@/shared/lib/format";
import { trackEvent } from "@/shared/lib/telemetry";

const LUX_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const CARD_TILTS = [-2.6, 0, 2.6] as const;

function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function NeshanAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
      <rect width="36" height="36" rx="9" fill="#1565C0" />
      <path
        d="M0 18C0 8.059 8.059 0 18 0h18v18c0 9.941-8.059 18-18 18H0V18z"
        fill="#1976D2"
        fillOpacity="0.45"
      />
      <path
        d="M26.6 9.4L9.2 16.5c-.9.37-.84 1.66.09 1.95l6.58 2.05 2.05 6.58c.29.93 1.58.99 1.95.09L27.97 9.8a1.05 1.05 0 0 0-1.37-1.37z"
        fill="#FFFFFF"
      />
      <path
        d="M27.3 9.1L15.87 20.5l2.05 6.58c.29.93 1.58.99 1.95.09L27.97 9.8a1.05 1.05 0 0 0-.67-.7z"
        fill="#BBDEFB"
      />
    </svg>
  );
}

function BaladAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
      <rect width="36" height="36" rx="9" fill="#00897B" />
      <rect x="2" y="2" width="32" height="32" rx="7.5" fill="#00A693" />
      <path
        d="M11 25.5V17a5.5 5.5 0 0 1 5.5-5.5H24"
        stroke="#FFFFFF"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path
        d="M20.5 8L25 11.5L20.5 15"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="8.5" y="23" width="5" height="5" rx="1.6" fill="#FFCA28" />
    </svg>
  );
}

function GoogleMapsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
      <rect width="36" height="36" rx="9" fill="#FFFFFF" />
      <rect
        x="0.75"
        y="0.75"
        width="34.5"
        height="34.5"
        rx="8.25"
        stroke="#E2DCD3"
        strokeWidth="1.5"
      />
      <path
        d="M18 6.5c-4.97 0-9 4.03-9 9 0 6.35 7.72 13.12 8.05 13.4a1.45 1.45 0 0 0 1.9 0C19.28 28.62 27 21.85 27 15.5c0-4.97-4.03-9-9-9z"
        fill="#EA4335"
      />
      <path
        d="M18 6.5c-3.32 0-6.22 1.8-7.78 4.48L18 17.5l6.85-5.74A8.97 8.97 0 0 0 18 6.5z"
        fill="#4285F4"
      />
      <path
        d="M10.22 10.98A8.93 8.93 0 0 0 9 15.5c0 2.83 1.56 5.86 3.55 8.35L19.4 16.3l-9.18-5.32z"
        fill="#FBBC04"
      />
      <path
        d="M24.85 11.76L12.55 23.85c2.42 3.02 5.15 4.86 5.45 5.05.3-.19 7.45-6.52 8.78-11.98.15-.62.22-1.26.22-1.92 0-1.34-.3-2.62-.83-3.76l-1.32.52z"
        fill="#34A853"
      />
      <rect x="14.5" y="12" width="7" height="7" rx="3.5" fill="#FFFFFF" />
    </svg>
  );
}

function SteamingCoffeeIcon({ className }: { className?: string }) {
  const wisps = [
    { d: "M6 5.4c-.6-1.1.6-2.2 0-3.5", delay: 0 },
    { d: "M10 5.4c-.6-1.3.6-2.5 0-3.9", delay: 0.35 },
    { d: "M14 5.4c-.6-1.1.6-2.2 0-3.5", delay: 0.7 },
  ];

  return (
    <span className="inline-flex shrink-0 items-center justify-center [contain:layout_paint]">
      <svg
        viewBox="0 -3 24 27"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        {wisps.map((wisp) => (
          <motion.path
            key={wisp.d}
            d={wisp.d}
            animate={{
              y: [0.8, -2, 0.8],
              opacity: [0.35, 1, 0.35],
            }}
            transition={{
              duration: 2.2,
              delay: wisp.delay,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          />
        ))}
        <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
        <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
      </svg>
    </span>
  );
}

export function CafeBioLanding() {
  const [siteInfo, setSiteInfo] = useState<CafeSiteConfig | null>(null);
  const [menuBundle, setMenuBundle] = useState<PublicMenuBundleOut | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<"phone" | "location" | null>(null);
  const [pinnedInfo, setPinnedInfo] = useState<"phone" | "location" | null>(null);
  const [tappedCardId, setTappedCardId] = useState<string | null>(null);
  const tappedCardTimerRef = useRef<number | null>(null);

  const handleSignatureCardClick = (
    e: ReactMouseEvent<HTMLAnchorElement>,
    itemId: string,
  ) => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      e.preventDefault();
      setTappedCardId(itemId);
      if (tappedCardTimerRef.current !== null) {
        window.clearTimeout(tappedCardTimerRef.current);
      }
      tappedCardTimerRef.current = window.setTimeout(() => {
        setTappedCardId(null);
        tappedCardTimerRef.current = null;
      }, 1250);
    }
  };

  // Smooth Mouse Parallax (Active on Laptop/Desktop lg+ only)
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 85, damping: 24, mass: 0.6 });
  const smoothY = useSpring(mouseY, { stiffness: 85, damping: 24, mass: 0.6 });

  const rightPhotoX = useTransform(smoothX, [-1, 1], [-12, 12]);
  const rightPhotoY = useTransform(smoothY, [-1, 1], [-10, 10]);
  const leftPhotoX = useTransform(smoothX, [-1, 1], [12, -12]);
  const leftPhotoY = useTransform(smoothY, [-1, 1], [10, -10]);

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    mouseX.set(nx);
    mouseY.set(ny);
  };

  const handleMouseLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
  };

  const loadBioData = () => {
    setConnectionError(null);
    void Promise.all([
      api.get<CafeSiteConfig>("/api/v1/site/config"),
      api.get<PublicMenuBundleOut>("/api/v1/cafe/menu").catch(() => null),
    ])
      .then(([cfg, menu]) => {
        setSiteInfo(cfg);
        if (menu) {
          setMenuBundle(menu);
        }
      })
      .catch((err) => {
        setConnectionError(
          formatPersianError(
            err,
            "ارتباط با سرور کافه برقرار نشد. لطفاً اتصال اینترنت خود را بررسی کنید.",
          ),
        );
      });
  };

  useEffect(() => {
    trackEvent("page_view", { page: "bio_landing" });
    loadBioData();
    return () => {
      if (tappedCardTimerRef.current !== null) {
        window.clearTimeout(tappedCardTimerRef.current);
      }
    };
  }, []);

  const signatureItems = useMemo<MenuItemOut[]>(() => {
    if (!menuBundle) {
      return [];
    }
    const allItems = menuBundle.categories.flatMap((c) => c.items);
    const pool =
      menuBundle.featured_items.length >= 3
        ? menuBundle.featured_items
        : [
            ...menuBundle.featured_items,
            ...allItems.filter(
              (it) => !menuBundle.featured_items.some((f) => f.id === it.id),
            ),
          ];
    return pool.filter((it) => it.is_available && it.image_url).slice(0, 3);
  }, [menuBundle]);

  const cafeTitle = siteInfo?.site_name?.trim() || "کافه وایب";
  const mapUrl = typeof siteInfo?.extra?.map_url === "string" ? siteInfo.extra.map_url : "";
  const navLinks = buildNavigationLinks(
    siteInfo?.extra?.latitude,
    siteInfo?.extra?.longitude,
    mapUrl,
  );
  const instagramUrl = siteInfo?.social_links?.instagram ?? "";
  const effectiveInstagramUrl = instagramUrl || "https://instagram.com/cafevibe.ir";
  const addressText =
    siteInfo?.address?.trim() || "تهران، خیابان ولیعصر، بالاتر از پارک ساعی، پلاک 124";
  const workingHoursText =
    siteInfo?.working_hours?.trim() || "همه‌روزه 8:00 صبح تا 11:30 شب";
  const displayPhone = siteInfo?.phone?.trim() || "021-88441122";
  const telHref = `tel:${displayPhone.replace(/[^+\d]/g, "") || "02188441122"}`;
  const directLocationUrl =
    navLinks.googleMapsUrl ||
    navLinks.neshanUrl ||
    navLinks.baladUrl ||
    mapUrl ||
    "https://maps.google.com/?q=35.7575,51.4100";
  const rightHeroSrc =
    resolveMediaUrl(
      typeof siteInfo?.extra?.hero_right_image === "string"
        ? siteInfo.extra.hero_right_image
        : null,
    ) || "/gallery/cafe-interior.jpg";
  const leftHeroSrc =
    resolveMediaUrl(
      typeof siteInfo?.extra?.hero_left_image === "string"
        ? siteInfo.extra.hero_left_image
        : null,
    ) || "/gallery/cafe-corner.jpg";
  const activeInfo = hoveredInfo ?? pinnedInfo;

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setPinnedInfo(null);
        }
      }}
      className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-cafe-bg text-cafe-fg transition-colors duration-300"
    >
      {/* Warm Ambient Espresso/Copper Glow + Subtle Editorial Paper Dot Grain */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(184,93,59,0.16),transparent_62%)] dark:bg-[radial-gradient(circle_at_50%_42%,rgba(212,140,106,0.18),transparent_62%)]"
      />
      <div
        aria-hidden="true"
        style={{
          backgroundImage:
            "radial-gradient(rgba(184, 93, 59, 0.24) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
        className="pointer-events-none absolute inset-0 opacity-30 dark:opacity-20"
      />

      {/* Floating Theme Toggle (Top-Left Frosted Button) */}
      <div className="absolute top-4 left-4 z-30 lg:top-6 lg:left-6">
        <CafeThemeToggle className="h-10 w-10 border-[rgba(255,240,225,0.28)] bg-[#120E0C]/62 text-[#FAF7F2] backdrop-blur-md hover:border-[#D48C6A] hover:text-[#D48C6A] lg:h-11 lg:w-11" />
      </div>

      {/* =====================================================================
          MOBILE & TABLET (< lg): STATIC CORNER-CUT PHOTOS
          - Photo 1: Top-Left Corner (سمت چپ بالا گوشه)
          - Photo 2: Bottom-Right Corner (سمت راست گوشه پایین)
          - Laptop (lg+) below remains 100% untouched
         ===================================================================== */}
      {/* Mobile Top-Left Corner Photo */}
      <div className="pointer-events-none absolute top-0 left-0 z-10 h-[54dvh] w-full sm:h-[55dvh] sm:w-[86vw] lg:hidden">
        <div
          style={{ clipPath: "polygon(0% 0%, 100% 0%, 0% 100%)" }}
          className="relative h-full w-full overflow-hidden"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={leftHeroSrc}
            alt={cafeTitle}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-[#120E0C]/18 via-transparent to-[#120E0C]/38" />
        </div>

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="mobileTopLeftCut" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#B85D3B" stopOpacity="0.3" />
              <stop offset="50%" stopColor="#E6A985" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#D48C6A" stopOpacity="0.3" />
            </linearGradient>
          </defs>
          <line
            x1="100"
            y1="0"
            x2="0"
            y2="100"
            stroke="url(#mobileTopLeftCut)"
            strokeWidth="0.75"
          />
        </svg>
      </div>

      {/* Mobile Bottom-Right Corner Photo */}
      <div className="pointer-events-none absolute right-0 bottom-0 z-10 h-[54dvh] w-full sm:h-[55dvh] sm:w-[86vw] lg:hidden">
        <div
          style={{ clipPath: "polygon(100% 0%, 100% 100%, 0% 100%)" }}
          className="relative h-full w-full overflow-hidden"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={rightHeroSrc}
            alt={cafeTitle}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-tl from-[#120E0C]/18 via-transparent to-[#120E0C]/38" />
        </div>

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="mobileBottomRightCut" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#D48C6A" stopOpacity="0.3" />
              <stop offset="50%" stopColor="#E6A985" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#B85D3B" stopOpacity="0.3" />
            </linearGradient>
          </defs>
          <line
            x1="100"
            y1="0"
            x2="0"
            y2="100"
            stroke="url(#mobileBottomRightCut)"
            strokeWidth="0.75"
          />
        </svg>
      </div>

      {/* =====================================================================
          LAPTOP & DESKTOP (lg+): ANIMATED PARALLAX + KEN BURNS FLANKING PHOTOS
         ===================================================================== */}
      <motion.div
        initial={{ x: 84, y: -20, opacity: 0 }}
        animate={{ x: 0, y: 0, opacity: 1 }}
        transition={{ duration: 0.85, ease: LUX_EASE }}
        style={{ x: rightPhotoX, y: rightPhotoY }}
        className="pointer-events-none absolute -inset-y-4 -right-4 z-10 hidden w-[29vw] lg:block xl:w-[32vw]"
      >
        <div
          style={{ clipPath: "polygon(38% 0%, 100% 0%, 100% 100%, 0% 100%)" }}
          className="relative h-full w-full overflow-hidden"
        >
          <motion.img
            src={rightHeroSrc}
            alt={cafeTitle}
            animate={{ scale: [1.04, 1.11, 1.04] }}
            transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-l from-[#120E0C]/28 via-[#120E0C]/10 to-[#120E0C]/45" />
        </div>

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="copperRightCut" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#D48C6A" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#E6A985" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#B85D3B" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          <line
            x1="38"
            y1="0"
            x2="0"
            y2="100"
            stroke="url(#copperRightCut)"
            strokeWidth="0.7"
          />
        </svg>
      </motion.div>

      <motion.div
        initial={{ x: -84, y: 20, opacity: 0 }}
        animate={{ x: 0, y: 0, opacity: 1 }}
        transition={{ duration: 0.85, delay: 0.08, ease: LUX_EASE }}
        style={{ x: leftPhotoX, y: leftPhotoY }}
        className="pointer-events-none absolute -inset-y-4 -left-4 z-10 hidden w-[29vw] lg:block xl:w-[32vw]"
      >
        <div
          style={{ clipPath: "polygon(0% 0%, 100% 0%, 62% 100%, 0% 100%)" }}
          className="relative h-full w-full overflow-hidden"
        >
          <motion.img
            src={leftHeroSrc}
            alt={cafeTitle}
            animate={{ scale: [1.1, 1.03, 1.1] }}
            transition={{ duration: 20, repeat: Infinity, ease: "easeInOut" }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#120E0C]/28 via-[#120E0C]/10 to-[#120E0C]/45" />
        </div>

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="copperLeftCut" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#B85D3B" stopOpacity="0.25" />
              <stop offset="50%" stopColor="#E6A985" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#D48C6A" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          <line
            x1="100"
            y1="0"
            x2="62"
            y2="100"
            stroke="url(#copperLeftCut)"
            strokeWidth="0.7"
          />
        </svg>
      </motion.div>

      {/* =====================================================================
          UNIFIED CENTER FROSTED WARM GLASS EDITORIAL PANEL (MOBILE + LAPTOP)
          1) Centered Cafe Title
          2) Stacked Single-Line Address & Working Hours
          3) 3 Tilted Signature Item Cards ("پیشنهاد ویژه باریستا")
          4) Shimmering Menu CTA with Steaming Coffee Cup Icon
          5) 3 Icon-Only Action Buttons + Floating Popover with Native App Icons
         ===================================================================== */}
      <motion.section
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.58, delay: 0.1, ease: LUX_EASE }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setPinnedInfo(null);
          }
        }}
        className="relative z-20 mx-auto my-4 flex w-[94vw] max-w-[420px] flex-col items-center space-y-3.5 rounded-3xl border border-cafe-border/80 bg-cafe-card/54 px-3 py-5 shadow-[0_24px_64px_rgba(28,20,17,0.16)] backdrop-blur-md sm:max-w-[460px] sm:space-y-4 sm:px-6 sm:py-6 lg:my-6 lg:w-full lg:max-w-[540px] lg:px-7 lg:py-6 xl:max-w-[590px] xl:space-y-5 xl:px-9 xl:py-7 dark:bg-[#1C1613]/56 dark:shadow-[0_30px_80px_rgba(0,0,0,0.65)]"
      >
        {connectionError && (
          <div className="flex w-full items-center justify-between gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-extrabold text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
            <span>{connectionError}</span>
            <button
              type="button"
              onClick={loadBioData}
              className="shrink-0 cursor-pointer rounded-xl bg-rose-800 px-3 py-1.5 text-[11px] font-black text-white transition hover:opacity-90 dark:bg-rose-700"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {/* Centered Large Cafe Title */}
        <div onClick={() => setPinnedInfo(null)} className="text-center">
          <h1 className="text-4xl font-black tracking-tight text-cafe-fg sm:text-5xl lg:text-6xl xl:text-7xl">
            {cafeTitle}
          </h1>
        </div>

        {/* TOP: Stacked Single-Line Address & Working Hours (Auto-scales, NEVER shows ...) */}
        <div onClick={() => setPinnedInfo(null)} className="flex w-full flex-col items-center gap-2">
          <div className="@container flex w-full items-center justify-center rounded-2xl border border-cafe-border/80 bg-cafe-well/56 px-2.5 py-3 backdrop-blur-sm sm:px-4">
            <div className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[clamp(10px,3.75cqw,15px)] font-black text-cafe-fg sm:text-sm xl:text-base">
              <MapPin className="h-4 w-4 shrink-0 text-cafe-accent" />
              <span>{toPersianDigits(addressText)}</span>
            </div>
          </div>

          <div className="@container flex w-full items-center justify-center rounded-2xl border border-cafe-border/80 bg-cafe-well/56 px-2.5 py-3 backdrop-blur-sm sm:px-4">
            <div className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[clamp(11px,4.2cqw,15.5px)] font-black text-cafe-fg sm:text-sm xl:text-base">
              <Clock className="h-4 w-4 shrink-0 text-cafe-olive" />
              <span>ساعت کاری: {toPersianDigits(workingHoursText)}</span>
            </div>
          </div>
        </div>

        {/* FLOATING TILTED SIGNATURE ITEMS SHOWCASE ("پیشنهاد ویژه باریستا") */}
        {signatureItems.length > 0 && (
          <div className="w-full pt-0.5">
            <div className="mb-2 flex items-center justify-center gap-2 lg:mb-2.5">
              <span className="h-px flex-1 bg-gradient-to-l from-cafe-accent/45 to-transparent" />
              <span className="text-xs font-black tracking-wide text-cafe-fg sm:text-sm">
                پیشنهاد ویژه باریستا
              </span>
              <span className="h-px flex-1 bg-gradient-to-r from-cafe-accent/45 to-transparent" />
            </div>

            <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 lg:gap-3 lg:px-1">
              {signatureItems.map((item, idx) => {
                const tilt = CARD_TILTS[idx] ?? 0;
                const imgSrc = resolveMediaUrl(item.image_url);
                const isPopped = tappedCardId === item.id;
                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 12, rotate: tilt }}
                    animate={{
                      opacity: 1,
                      y: isPopped ? -9 : idx === 1 ? -4 : 0,
                      rotate: isPopped ? 0 : tilt,
                      scale: isPopped ? 1.07 : 1,
                    }}
                    whileHover={{ y: -7, rotate: 0, scale: 1.05, zIndex: 20 }}
                    style={{ zIndex: isPopped ? 30 : 1 }}
                    transition={{ type: "spring", stiffness: 280, damping: 22 }}
                  >
                    <Link
                      href="/menu"
                      onClick={(e) => handleSignatureCardClick(e, item.id)}
                      className={`@container group block overflow-hidden rounded-2xl border bg-cafe-card/72 p-1.5 backdrop-blur-sm transition dark:shadow-[0_14px_28px_rgba(0,0,0,0.45)] ${
                        isPopped
                          ? "border-cafe-accent shadow-[0_16px_32px_rgba(184,93,59,0.22)]"
                          : "border-cafe-border/85 shadow-[0_10px_24px_rgba(28,20,17,0.08)] hover:border-cafe-accent"
                      }`}
                    >
                      <div className="relative h-18 w-full overflow-hidden rounded-xl bg-cafe-well sm:h-20 xl:h-24">
                        {imgSrc ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={imgSrc}
                            alt={item.name}
                            className={`h-full w-full object-cover transition duration-500 group-hover:scale-110 ${
                              isPopped ? "scale-110" : ""
                            }`}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-cafe-muted">
                            <Coffee className="h-5 w-5 lg:h-6 lg:w-6" />
                          </div>
                        )}
                      </div>
                      <div className="mt-1.5 pb-0.5 text-center">
                        <p
                          className={`whitespace-nowrap text-[clamp(9.5px,10.5cqw,13.5px)] font-black leading-snug transition group-hover:text-cafe-accent sm:text-xs lg:text-[13px] ${
                            isPopped ? "text-cafe-accent" : "text-cafe-fg"
                          }`}
                        >
                          {item.name}
                        </p>
                        <p className="mt-0.5 whitespace-nowrap text-[clamp(10.5px,11.2cqw,13px)] font-black text-cafe-accent sm:text-xs">
                          {formatToman(item.price_toman)}
                        </p>
                      </div>
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}

        {/* MIDDLE: SHIMMERING LIVE MENU CTA WITH ISOLATED GPU COMPOSITING (ZERO JITTER) */}
        <div className="w-full">
          <Link
            href="/menu"
            className="group relative flex w-full items-center justify-between rounded-2xl bg-cafe-cta px-5 py-4 text-[clamp(14px,4.2vw,17px)] font-black text-cafe-cta-fg shadow-[0_16px_36px_rgba(28,20,17,0.22)] transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.985] sm:px-6 sm:py-4.5 sm:text-base lg:px-7 lg:text-lg xl:px-8 xl:py-5 xl:text-xl dark:shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
          >
            {/* Isolated Paint-Contained Shimmer Layer so Text Never Re-rasterizes */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl [contain:paint]"
            >
              <motion.span
                initial={{ x: "-160%", skewX: -12 }}
                animate={{ x: "260%", skewX: -12 }}
                transition={{
                  duration: 2.6,
                  repeat: Infinity,
                  repeatDelay: 1.8,
                  ease: "easeInOut",
                }}
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 transform-gpu bg-gradient-to-r from-transparent via-white/22 to-transparent will-change-transform dark:via-[#120E0C]/20"
              />
            </span>

            <span className="relative z-10 inline-flex transform-gpu items-center gap-2.5 whitespace-nowrap [backface-visibility:hidden] lg:gap-3">
              <SteamingCoffeeIcon className="h-6 w-6 text-cafe-accent xl:h-7 xl:w-7 dark:text-[#120E0C]" />
              <span>مشاهده منوی کامل و قیمت‌ها</span>
            </span>

            <ArrowLeft className="relative z-10 h-5 w-5 shrink-0 transform-gpu transition-transform group-hover:-translate-x-1 xl:h-6 xl:w-6" />
          </Link>
        </div>

        {/* BOTTOM: 3 Icon-Only Buttons (Instagram, Phone, Location) + Floating Popover */}
        <div
          onMouseLeave={() => setHoveredInfo(null)}
          className="relative flex w-full flex-col items-center pt-0.5 lg:pt-1"
        >
          <AnimatePresence mode="wait">
            {activeInfo === "phone" && (
              <motion.div
                key="phone-preview"
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.18, ease: LUX_EASE }}
                className="absolute bottom-full z-40 pb-2.5 lg:pb-3"
              >
                <div className="inline-flex items-center gap-2.5 rounded-2xl border border-cafe-border bg-cafe-card px-5 py-3 text-base font-black text-cafe-fg shadow-[0_18px_42px_rgba(28,20,17,0.2)] lg:gap-3 lg:px-6 lg:py-3.5 lg:text-lg xl:text-xl dark:shadow-[0_20px_48px_rgba(0,0,0,0.68)]">
                  <Phone className="h-4 w-4 text-cafe-olive lg:h-5 lg:w-5" />
                  <span dir="ltr" className="tabular-nums tracking-wide">
                    {toPersianDigits(displayPhone)}
                  </span>
                </div>
              </motion.div>
            )}

            {activeInfo === "location" && (
              <motion.div
                key="location-preview"
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.18, ease: LUX_EASE }}
                className="absolute inset-x-0 bottom-full z-40 mx-auto w-full max-w-[530px] pb-2.5 lg:pb-3"
              >
                <div className="@container space-y-3 rounded-3xl border border-cafe-border bg-cafe-card p-3.5 shadow-[0_20px_50px_rgba(28,20,17,0.22)] sm:p-4 lg:space-y-3.5 lg:p-5 dark:shadow-[0_24px_56px_rgba(0,0,0,0.72)]">
                  <div className="flex items-center justify-center gap-1.5 whitespace-nowrap text-[clamp(10px,3.7cqw,17px)] font-black text-cafe-fg sm:text-sm lg:gap-2 lg:text-base xl:text-lg">
                    <MapPin className="h-4 w-4 shrink-0 text-cafe-accent lg:h-5 lg:w-5 xl:h-6 xl:w-6" />
                    <span>{toPersianDigits(addressText)}</span>
                  </div>

                  {(navLinks.neshanUrl || navLinks.baladUrl || navLinks.googleMapsUrl) && (
                    <div className="grid grid-cols-3 gap-2 lg:gap-3">
                      {navLinks.neshanUrl && (
                        <a
                          href={navLinks.neshanUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-center gap-1.5 rounded-2xl border border-cafe-border bg-cafe-well px-2.5 py-2.5 text-xs font-black text-cafe-fg transition hover:-translate-y-0.5 hover:border-[#1976D2] hover:bg-cafe-card sm:text-sm lg:gap-2.5 lg:px-4 lg:py-3 xl:text-base"
                        >
                          <NeshanAppIcon className="h-7 w-7 shrink-0 sm:h-8 sm:w-8 xl:h-9 xl:w-9" />
                          <span>نشان</span>
                        </a>
                      )}
                      {navLinks.baladUrl && (
                        <a
                          href={navLinks.baladUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-center gap-1.5 rounded-2xl border border-cafe-border bg-cafe-well px-2.5 py-2.5 text-xs font-black text-cafe-fg transition hover:-translate-y-0.5 hover:border-[#00A693] hover:bg-cafe-card sm:text-sm lg:gap-2.5 lg:px-4 lg:py-3 xl:text-base"
                        >
                          <BaladAppIcon className="h-7 w-7 shrink-0 sm:h-8 sm:w-8 xl:h-9 xl:w-9" />
                          <span>بلد</span>
                        </a>
                      )}
                      {navLinks.googleMapsUrl && (
                        <a
                          href={navLinks.googleMapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-center gap-1.5 rounded-2xl border border-cafe-border bg-cafe-well px-2.5 py-2.5 text-xs font-black text-cafe-fg transition hover:-translate-y-0.5 hover:border-[#EA4335] hover:bg-cafe-card sm:text-sm lg:gap-2.5 lg:px-4 lg:py-3 xl:text-base"
                        >
                          <GoogleMapsAppIcon className="h-7 w-7 shrink-0 sm:h-8 sm:w-8 xl:h-9 xl:w-9" />
                          <span>گوگل‌مپ</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center justify-center gap-3.5 lg:gap-4">
            {/* 1. Instagram: Direct Open */}
            <motion.a
              whileHover={{ y: -3, scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              href={effectiveInstagramUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="اینستاگرام"
              onMouseEnter={() => setHoveredInfo(null)}
              onClick={() => setPinnedInfo(null)}
              className="flex h-13 w-13 items-center justify-center rounded-2xl border border-cafe-border/80 bg-cafe-well/60 text-cafe-fg shadow-[0_8px_22px_rgba(28,20,17,0.06)] backdrop-blur-sm transition hover:border-cafe-accent hover:bg-cafe-card hover:text-cafe-accent sm:h-14 sm:w-14 xl:h-15 xl:w-15 dark:shadow-[0_12px_28px_rgba(0,0,0,0.35)]"
            >
              <InstagramGlyph className="h-5 w-5 sm:h-6 sm:w-6" />
            </motion.a>

            {/* 2. Phone: Shows Number AND Directly Opens Dialer */}
            <motion.a
              whileHover={{ y: -3, scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              href={telHref}
              aria-label="تماس تلفنی"
              onMouseEnter={() => setHoveredInfo("phone")}
              onFocus={() => setHoveredInfo("phone")}
              onClick={() => setPinnedInfo("phone")}
              className={`flex h-13 w-13 items-center justify-center rounded-2xl border bg-cafe-well/60 shadow-[0_8px_22px_rgba(28,20,17,0.06)] backdrop-blur-sm transition sm:h-14 sm:w-14 xl:h-15 xl:w-15 dark:shadow-[0_12px_28px_rgba(0,0,0,0.35)] ${
                activeInfo === "phone"
                  ? "border-cafe-olive bg-cafe-card text-cafe-olive"
                  : "border-cafe-border/80 text-cafe-fg hover:border-cafe-olive hover:bg-cafe-card hover:text-cafe-olive"
              }`}
            >
              <Phone className="h-5 w-5 sm:h-6 sm:w-6" />
            </motion.a>

            {/* 3. Location: Shows Enlarged Address + App Icons AND Directly Opens Map */}
            <motion.a
              whileHover={{ y: -3, scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              href={directLocationUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="لوکیشن و مسیریابی"
              onMouseEnter={() => setHoveredInfo("location")}
              onFocus={() => setHoveredInfo("location")}
              onClick={() => setPinnedInfo("location")}
              className={`flex h-13 w-13 items-center justify-center rounded-2xl border bg-cafe-well/60 shadow-[0_8px_22px_rgba(28,20,17,0.06)] backdrop-blur-sm transition sm:h-14 sm:w-14 xl:h-15 xl:w-15 dark:shadow-[0_12px_28px_rgba(0,0,0,0.35)] ${
                activeInfo === "location"
                  ? "border-cafe-accent bg-cafe-card text-cafe-accent"
                  : "border-cafe-border/80 text-cafe-fg hover:border-cafe-accent hover:bg-cafe-card hover:text-cafe-accent"
              }`}
            >
              <MapPin className="h-5 w-5 sm:h-6 sm:w-6" />
            </motion.a>
          </div>
        </div>
      </motion.section>
    </div>
  );
}
