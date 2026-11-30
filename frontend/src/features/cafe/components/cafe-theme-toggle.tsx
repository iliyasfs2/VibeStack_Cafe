"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Moon, Sun } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export const CAFE_THEME_STORAGE_KEY = "vs_cafe_theme";
const THEME_SYNC_EVENT = "vs-cafe-theme-change";

export type CafeThemeMode = "light" | "dark";

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

export function readStoredCafeTheme(): CafeThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    const stored = window.localStorage.getItem(CAFE_THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") {
      return stored;
    }
  } catch {
    // Ignore storage read error
  }
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function applyCafeThemeToDom(mode: CafeThemeMode): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.classList.toggle("dark", mode === "dark");
  document.documentElement.style.colorScheme = mode;
}

/** Keeps <html class="dark"> synchronized across all client routes, tabs, and history restores. */
export function CafeThemeSync() {
  const pathname = usePathname();

  useEffect(() => {
    applyCafeThemeToDom(readStoredCafeTheme());
  }, [pathname]);

  useEffect(() => {
    const sync = () => applyCafeThemeToDom(readStoredCafeTheme());
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === CAFE_THEME_STORAGE_KEY) {
        sync();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(THEME_SYNC_EVENT, sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(THEME_SYNC_EVENT, sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  return null;
}

function runFallbackCirclePulse(cx: number, cy: number, maxRadius: number, openingDark: boolean) {
  try {
    const overlay = document.createElement("div");
    overlay.style.position = "fixed";
    overlay.style.inset = "0";
    overlay.style.pointerEvents = "none";
    overlay.style.zIndex = "9999";
    overlay.style.background = openingDark ? "#120E0C" : "#120E0C";
    overlay.style.opacity = openingDark ? "0.28" : "0.22";
    document.body.appendChild(overlay);

    const anim = overlay.animate(
      openingDark
        ? [
            { clipPath: `circle(0px at ${cx}px ${cy}px)`, opacity: 0.35 },
            { clipPath: `circle(${maxRadius}px at ${cx}px ${cy}px)`, opacity: 0 },
          ]
        : [
            { clipPath: `circle(${maxRadius}px at ${cx}px ${cy}px)`, opacity: 0.28 },
            { clipPath: `circle(0px at ${cx}px ${cy}px)`, opacity: 0 },
          ],
      {
        duration: 460,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
      },
    );
    anim.onfinish = () => overlay.remove();
  } catch {
    // Ignore in environments without Web Animations API (e.g. jsdom)
  }
}

export function CafeThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<CafeThemeMode>("light");
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const syncFromDomOrStorage = () => {
      const current = readStoredCafeTheme();
      applyCafeThemeToDom(current);
      setTheme(current);
    };

    syncFromDomOrStorage();
    setMounted(true);

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === CAFE_THEME_STORAGE_KEY) {
        syncFromDomOrStorage();
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(THEME_SYNC_EVENT, syncFromDomOrStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(THEME_SYNC_EVENT, syncFromDomOrStorage);
    };
  }, []);

  const commitTheme = (next: CafeThemeMode) => {
    setTheme(next);
    applyCafeThemeToDom(next);
    try {
      window.localStorage.setItem(CAFE_THEME_STORAGE_KEY, next);
      window.dispatchEvent(new Event(THEME_SYNC_EVENT));
    } catch {
      // Ignore storage write error in restricted webviews
    }
  };

  const toggleTheme = () => {
    const next: CafeThemeMode = theme === "dark" ? "light" : "dark";
    const openingDark = next === "dark";

    const rect = buttonRef.current?.getBoundingClientRect();
    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;
    const cx = rect ? rect.left + rect.width / 2 : 28;
    const cy = rect ? rect.top + rect.height / 2 : 28;
    const maxRadius = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy)) || 1200;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const doc = document as DocumentWithViewTransition;
    if (
      !prefersReducedMotion &&
      vw > 0 &&
      vh > 0 &&
      typeof doc.startViewTransition === "function"
    ) {
      const root = document.documentElement;
      const dirClass = openingDark ? "theme-opening" : "theme-closing";
      root.classList.add("theme-transitioning", dirClass);

      const transition = doc.startViewTransition(() => {
        commitTheme(next);
      });

      transition.ready
        .then(() => {
          root.animate(
            {
              clipPath: openingDark
                ? [`circle(0px at ${cx}px ${cy}px)`, `circle(${maxRadius}px at ${cx}px ${cy}px)`]
                : [`circle(${maxRadius}px at ${cx}px ${cy}px)`, `circle(0px at ${cx}px ${cy}px)`],
            },
            {
              duration: openingDark ? 540 : 480,
              easing: openingDark
                ? "cubic-bezier(0.22, 1, 0.36, 1)"
                : "cubic-bezier(0.4, 0, 0.2, 1)",
              fill: "forwards",
              pseudoElement: openingDark
                ? "::view-transition-new(root)"
                : "::view-transition-old(root)",
            },
          );
        })
        .catch(() => {
          // Ignore interrupted transition
        });

      transition.finished
        .catch(() => {
          // Ignore interrupted transition
        })
        .finally(() => {
          root.classList.remove("theme-transitioning", "theme-opening", "theme-closing");
        });
      return;
    }

    commitTheme(next);
    if (!prefersReducedMotion && vw > 0 && vh > 0) {
      runFallbackCirclePulse(cx, cy, maxRadius, openingDark);
    }
  };

  const isDark = mounted && theme === "dark";

  return (
    <motion.button
      ref={buttonRef}
      type="button"
      whileTap={{ scale: 0.9 }}
      onClick={toggleTheme}
      title={isDark ? "تم روز (کاغذی گرم)" : "تم شب (اسپرسو برشته)"}
      aria-label={isDark ? "تغییر به تم روشن" : "تغییر به تم تیره"}
      className={`relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-cafe-border bg-cafe-card text-cafe-fg transition-colors duration-200 hover:border-cafe-accent hover:text-cafe-accent ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {isDark ? (
          <motion.span
            key="sun"
            initial={{ rotate: -70, scale: 0.5, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: 70, scale: 0.5, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="inline-flex items-center justify-center"
          >
            <Sun className="h-4 w-4 stroke-[1.95] text-cafe-accent" />
          </motion.span>
        ) : (
          <motion.span
            key="moon"
            initial={{ rotate: 70, scale: 0.5, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: -70, scale: 0.5, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="inline-flex items-center justify-center"
          >
            <Moon className="h-4 w-4 stroke-[1.95]" />
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
