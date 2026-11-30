"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Clock,
  Coffee,
  CreditCard,
  Droplets,
  Flame,
  HandCoins,
  MessageCircle,
  Minus,
  Plus,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  buildCartLineKey,
  readActiveQrToken,
  readSavedLastOrder,
  saveActiveQrToken,
  saveLastOrder,
  useCafeCartStore,
  type CartEntry,
  type SavedGuestOrder,
} from "@/features/cafe/cart-store";
import { CafeThemeToggle } from "@/features/cafe/components/cafe-theme-toggle";
import type {
  CafeSiteConfig,
  DiscountValidateOut,
  MenuItemOut,
  OrderOut,
  OrderPaymentMethod,
  PublicMenuBundleOut,
  WaiterCallReason,
} from "@/features/cafe/types";
import { api, formatPersianError, isApiError } from "@/shared/lib/api-client";
import {
  formatToman,
  resolveMediaUrl,
  toPersianDigits,
} from "@/shared/lib/format";
import { trackEvent } from "@/shared/lib/telemetry";

interface CafeMenuExperienceProps {
  qrToken?: string;
  tableRef?: string;
  catalogMode?: boolean;
  showBioLink?: boolean;
}

const LUX_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const PHONE_CLEAN_RE = /^09\d{9}$/;
const WAITER_COOLDOWN_KEY = "vs_cafe_waiter_cooldown_until";

function isDrinkItem(item: MenuItemOut, categorySlug?: string): boolean {
  if (categorySlug === "bakery") {
    return false;
  }
  const text = `${item.name} ${item.description ?? ""}`.toLowerCase();
  if (/کیک|کروسان|شیرینی|کوکی|دسر|براونی|تارت|چیزکیک/.test(text)) {
    return false;
  }
  return true;
}

function isColdDrink(item: MenuItemOut, categorySlug?: string): boolean {
  if (categorySlug === "cold-bar") {
    return true;
  }
  const text = `${item.name} ${item.description ?? ""}`;
  return /آیس|کلد|سرد|یخ|شیک|اسموتی|لیموناد|موهیتو/.test(text);
}

function ConciergeBellIcon({ className }: { className?: string }) {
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
      <path d="M3 20h18" />
      <path d="M5 20v-2a7 7 0 0 1 14 0v2" />
      <path d="M12 7v4" />
      <path d="M10 7h4" />
    </svg>
  );
}

function getBaseItemDisplayName(snapshotName: string): string {
  const idx = snapshotName.indexOf(" (");
  return idx > 0 ? snapshotName.slice(0, idx) : snapshotName;
}

export function CafeMenuExperience({
  qrToken,
  tableRef,
  catalogMode = false,
  showBioLink = false,
}: CafeMenuExperienceProps) {
  const [effectiveQr, setEffectiveQr] = useState<string | null>(qrToken ?? null);
  const [siteInfo, setSiteInfo] = useState<CafeSiteConfig | null>(null);
  const [bundle, setBundle] = useState<PublicMenuBundleOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<string>("all");

  const [lastOrder, setLastOrder] = useState<SavedGuestOrder | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderOut | null>(null);
  const [reordering, setReordering] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [waiterOpen, setWaiterOpen] = useState(false);
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [waiterCooldownSec, setWaiterCooldownSec] = useState(0);

  // Checkout state
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>("online");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [upsellDismissed, setUpsellDismissed] = useState(false);

  const [discountInput, setDiscountInput] = useState("");
  const [discountDrawerOpen, setDiscountDrawerOpen] = useState(false);
  const [appliedDiscount, setAppliedDiscount] = useState<DiscountValidateOut | null>(null);
  const [discountBusy, setDiscountBusy] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const cartLines = useCafeCartStore((s) => s.lines);
  const increment = useCafeCartStore((s) => s.increment);
  const incrementLine = useCafeCartStore((s) => s.incrementLine);
  const decrementLine = useCafeCartStore((s) => s.decrementLine);
  const decrement = useCafeCartStore((s) => s.decrement);
  const replaceCart = useCafeCartStore((s) => s.replaceCart);
  const clearCart = useCafeCartStore((s) => s.clear);

  const cafeTitle = siteInfo?.site_name?.trim() || "کافه وایب";
  const cafeSubtitle = siteInfo?.tagline?.trim() || "قهوه تخصصی · شیرینی روز";

  const flashToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    if (catalogMode) {
      setEffectiveQr(null);
      trackEvent("page_view", { page: "catalog_menu" });
      return;
    }
    if (qrToken) {
      saveActiveQrToken(qrToken);
      setEffectiveQr(qrToken);
    } else if (!tableRef) {
      const cached = readActiveQrToken();
      if (cached) {
        setEffectiveQr(cached);
      }
    }
    const saved = readSavedLastOrder();
    setLastOrder(saved);
    try {
      const profileRaw = window.localStorage.getItem("vs_cafe_guest_profile");
      if (profileRaw) {
        const parsed = JSON.parse(profileRaw) as { name?: string; phone?: string };
        if (parsed.name) {
          setCustomerName(parsed.name);
        }
        if (parsed.phone) {
          setCustomerPhone(parsed.phone);
        }
      }
      const cooldownRaw = window.sessionStorage.getItem(WAITER_COOLDOWN_KEY);
      if (cooldownRaw) {
        const rem = Math.ceil((Number(cooldownRaw) - Date.now()) / 1000);
        if (rem > 0) {
          setWaiterCooldownSec(rem);
        }
      }
    } catch {
      // Ignore storage error
    }
    if (saved?.orderId) {
      void api
        .get<OrderOut>(`/api/v1/cafe/orders/${saved.orderId}`)
        .then((ord) => {
          if (ord.status === "placed" || ord.status === "preparing" || ord.status === "ready") {
            setActiveOrder(ord);
          }
        })
        .catch(() => {
          // Ignore stale/not-found local order
        });
    }
    trackEvent("page_view", {
      page: qrToken || tableRef ? "table_qr_menu" : "public_menu",
    });
  }, [qrToken, tableRef, catalogMode]);

  // Live KDS polling for customer's active order
  useEffect(() => {
    if (
      !activeOrder ||
      activeOrder.status === "delivered" ||
      activeOrder.status === "cancelled"
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void api
        .get<OrderOut>(`/api/v1/cafe/orders/${activeOrder.id}`)
        .then((updated) => {
          setActiveOrder(updated);
        })
        .catch(() => {
          // Ignore transient poll error
        });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activeOrder]);

  const loadData = useCallback(
    async (tokenToUse: string | null, tableQuery: string | null) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [menuData, siteCfg] = await Promise.all([
          tokenToUse
            ? api.get<PublicMenuBundleOut>(
                `/api/v1/cafe/tables/${encodeURIComponent(tokenToUse)}/menu`,
              )
            : tableQuery
              ? api.get<PublicMenuBundleOut>("/api/v1/cafe/menu", {
                  table: tableQuery,
                })
              : api.get<PublicMenuBundleOut>("/api/v1/cafe/menu"),
          api.get<CafeSiteConfig>("/api/v1/site/config").catch(() => null),
        ]);
        setBundle(menuData);
        if (!catalogMode && menuData.table?.qr_token) {
          saveActiveQrToken(menuData.table.qr_token);
          setEffectiveQr(menuData.table.qr_token);
        }
        if (siteCfg) {
          setSiteInfo(siteCfg);
        }
        setActiveSection("all");
      } catch (err) {
        if ((tokenToUse || tableQuery) && isApiError(err) && err.status === 404) {
          setLoadError("میز انتخاب‌شده معتبر یا فعال نیست.");
          const fallback = await api
            .get<PublicMenuBundleOut>("/api/v1/cafe/menu")
            .catch(() => null);
          setBundle(fallback);
        } else {
          setLoadError(
            formatPersianError(
              err,
              "ارتباط با سرور کافه برقرار نشد. لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.",
            ),
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [catalogMode],
  );

  useEffect(() => {
    if (catalogMode) {
      void loadData(null, null);
    } else if (qrToken) {
      void loadData(qrToken, null);
    } else if (tableRef) {
      void loadData(null, tableRef);
    } else {
      void loadData(readActiveQrToken(), null);
    }
  }, [qrToken, tableRef, catalogMode, loadData]);

  useEffect(() => {
    const btn = pillRefs.current[activeSection];
    if (btn) {
      btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [activeSection]);

  const cartEntries = useMemo(() => Object.values(cartLines), [cartLines]);
  const totalCount = useMemo(
    () => cartEntries.reduce((acc, entry) => acc + entry.quantity, 0),
    [cartEntries],
  );
  const subtotalToman = useMemo(
    () => cartEntries.reduce((acc, entry) => acc + entry.item.price_toman * entry.quantity, 0),
    [cartEntries],
  );

  // Quantity per menu_item_id across all customized lines
  const itemQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of cartEntries) {
      map[entry.item.id] = (map[entry.item.id] ?? 0) + entry.quantity;
    }
    return map;
  }, [cartEntries]);

  // Smart Cross-Sell / Upsell (suggest high-margin pastries alongside coffee, or coffee alongside pastry)
  const { smartUpsellItems, upsellHeading } = useMemo<{
    smartUpsellItems: MenuItemOut[];
    upsellHeading: string;
  }>(() => {
    if (!bundle || cartEntries.length === 0) {
      return { smartUpsellItems: [], upsellHeading: "پیشنهاد باریستا" };
    }
    const inCartIds = new Set(cartEntries.map((e) => e.item.id));
    const bakeryCat = bundle.categories.find(
      (c) => c.category.slug === "bakery" || /کیک|شیرینی|دسر|کروسان/.test(c.category.title),
    );
    const espCat = bundle.categories.find(
      (c) => c.category.slug === "espresso-bar" || /اسپرسو|قهوه/.test(c.category.title),
    );

    const isBakeryEntry = (e: CartEntry) =>
      Boolean(bakeryCat && e.item.category_id === bakeryCat.category.id) ||
      !isDrinkItem(e.item);

    const firstDrinkEntry = cartEntries.find((e) => !isBakeryEntry(e));
    const firstBakeryEntry = cartEntries.find((e) => isBakeryEntry(e));

    const hasDrinkInCart = Boolean(firstDrinkEntry);
    const hasBakeryInCart = Boolean(firstBakeryEntry);

    if (hasDrinkInCart && !hasBakeryInCart && firstDrinkEntry) {
      const pastryPool = bakeryCat
        ? bakeryCat.items
        : bundle.categories.flatMap((c) => c.items).filter((i) => !isDrinkItem(i));
      const picks = pastryPool.filter((i) => i.is_available && !inCartIds.has(i.id)).slice(0, 2);
      const isCold = isColdDrink(firstDrinkEntry.item);
      return {
        smartUpsellItems: picks,
        upsellHeading: isCold
          ? `کنار ${firstDrinkEntry.item.name} خنکت:`
          : `کنار ${firstDrinkEntry.item.name} چی می‌چسبه؟`,
      };
    }

    if (hasBakeryInCart && !hasDrinkInCart && firstBakeryEntry) {
      const drinkPool = espCat
        ? espCat.items
        : bundle.categories.flatMap((c) => c.items).filter((i) => isDrinkItem(i));
      const picks = drinkPool.filter((i) => i.is_available && !inCartIds.has(i.id)).slice(0, 2);
      return {
        smartUpsellItems: picks,
        upsellHeading: `کنار ${firstBakeryEntry.item.name} چی بنوشی؟`,
      };
    }

    const fallbackPool =
      bundle.featured_items.length > 0
        ? bundle.featured_items
        : bundle.categories.flatMap((c) => c.items);
    const picks = fallbackPool.filter((i) => i.is_available && !inCartIds.has(i.id)).slice(0, 2);
    return {
      smartUpsellItems: picks,
      upsellHeading: "برای تکمیل سفارشت:",
    };
  }, [bundle, cartEntries]);

  useEffect(() => {
    if (totalCount === 0) {
      setUpsellDismissed(false);
    }
  }, [totalCount]);

  useEffect(() => {
    if (appliedDiscount && subtotalToman <= 0) {
      setAppliedDiscount(null);
    }
  }, [subtotalToman, appliedDiscount]);

  const totalDiscountToman = appliedDiscount?.valid ? appliedDiscount.discount_toman : 0;
  const finalTotalToman = Math.max(0, subtotalToman - totalDiscountToman);
  const canOrder = Boolean(!catalogMode && bundle?.can_order_now && bundle?.table && effectiveQr);

  const handleDirectAddItem = (item: MenuItemOut) => {
    if (!item.is_available || !canOrder) {
      return;
    }
    increment(item);
  };

  const handleOpenCheckout = () => {
    setOrderError(null);
    setSheetOpen(true);
    trackEvent("checkout_started", { subtotal_toman: subtotalToman });
  };

  useEffect(() => {
    if (waiterCooldownSec <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setWaiterCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [waiterCooldownSec]);

  const handleCallWaiter = async (reason: WaiterCallReason) => {
    if (!effectiveQr || waiterCooldownSec > 0) {
      return;
    }
    setCallingWaiter(true);
    try {
      await api.post("/api/v1/cafe/waiter-calls", { qr_token: effectiveQr, reason });
      setWaiterOpen(false);
      const until = Date.now() + 60_000;
      setWaiterCooldownSec(60);
      try {
        window.sessionStorage.setItem(WAITER_COOLDOWN_KEY, String(until));
      } catch {
        // Ignore storage error
      }
    } catch (err) {
      flashToast(formatPersianError(err, "ارسال درخواست به سالن‌دار انجام نشد؛ دوباره تلاش کنید."));
    } finally {
      setCallingWaiter(false);
    }
  };

  const handleApplyDiscount = async () => {
    if (!discountInput.trim() || subtotalToman <= 0) {
      return;
    }
    setDiscountBusy(true);
    setOrderError(null);
    try {
      const res = await api.post<DiscountValidateOut>("/api/v1/cafe/discounts/validate", {
        code: discountInput.trim(),
        subtotal_toman: subtotalToman,
      });
      setAppliedDiscount(res);
    } catch (err) {
      setOrderError(formatPersianError(err, "خطا در بررسی کد تخفیف؛ دوباره تلاش کنید."));
    } finally {
      setDiscountBusy(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (!effectiveQr || !bundle?.table || cartEntries.length === 0) {
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = toPersianDigits(customerPhone).replace(/\D/g, "");
    if (cleanName.length < 2) {
      setOrderError("لطفاً نام و نام خانوادگی خود را وارد کنید.");
      return;
    }
    if (!PHONE_CLEAN_RE.test(cleanPhone)) {
      setOrderError("لطفاً شماره موبایل معتبر (11 رقمی با 09) وارد کنید.");
      return;
    }
    setSubmittingOrder(true);
    setOrderError(null);
    try {
      try {
        window.localStorage.setItem(
          "vs_cafe_guest_profile",
          JSON.stringify({ name: cleanName, phone: cleanPhone }),
        );
      } catch {
        // Ignore storage error
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const created = await api.post<OrderOut>("/api/v1/cafe/orders", {
        qr_token: effectiveQr,
        items: cartEntries.map((e) => ({
          menu_item_id: e.item.id,
          quantity: e.quantity,
          notes: e.notes || undefined,
        })),
        payment_method: paymentMethod,
        discount_code: appliedDiscount?.valid ? appliedDiscount.code : undefined,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        callback_url: origin ? `${origin}/orders/callback` : undefined,
      });

      if (created.reorder_token) {
        const summary = created.items
          .map((i) => `${toPersianDigits(i.quantity)}× ${i.item_name_snapshot}`)
          .join("، ");
        const savedPayload: SavedGuestOrder = {
          orderId: created.id,
          orderNumber: created.order_number,
          reorderToken: created.reorder_token,
          summaryText: summary,
          items: created.items
            .filter((i) => Boolean(i.menu_item_id))
            .map((i) => {
              const openIdx = i.item_name_snapshot.indexOf(" (");
              const baseName =
                openIdx > 0 ? i.item_name_snapshot.slice(0, openIdx) : i.item_name_snapshot;
              const notes =
                openIdx > 0 && i.item_name_snapshot.endsWith(")")
                  ? i.item_name_snapshot.slice(openIdx + 2, -1)
                  : undefined;
              return {
                menuItemId: i.menu_item_id!,
                name: baseName,
                quantity: i.quantity,
                notes,
              };
            }),
        };
        saveLastOrder(savedPayload);
        setLastOrder(savedPayload);
      }

      clearCart();
      setSheetOpen(false);
      setActiveOrder(created);

      if (paymentMethod === "pay_at_table") {
        trackEvent("purchase_completed", {
          method: "pay_at_table",
          total_toman: created.total_toman,
        });
      }

      if (
        created.payment_url &&
        created.payment_authority &&
        !created.payment_authority.startsWith("MOCK-")
      ) {
        window.location.href = created.payment_url;
        return;
      }

      flashToast("سفارش شما ثبت شد و به باریستا ارسال گردید");
    } catch (err) {
      setOrderError(formatPersianError(err, "ثبت سفارش انجام نشد؛ اتصال اینترنت را بررسی کنید."));
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleQuickReorder = async () => {
    if (!lastOrder || !bundle || !canOrder) {
      return;
    }
    setReordering(true);
    setLoadError(null);
    try {
      let sourceLines = lastOrder.items;
      if (!sourceLines || sourceLines.length === 0) {
        const prevOrder = await api.get<OrderOut>(`/api/v1/cafe/orders/${lastOrder.orderId}`);
        sourceLines = prevOrder.items
          .filter((i) => Boolean(i.menu_item_id))
          .map((i) => ({
            menuItemId: i.menu_item_id!,
            name: i.item_name_snapshot,
            quantity: i.quantity,
          }));
      }

      const menuMap = new Map<string, MenuItemOut>();
      for (const cat of bundle.categories) {
        for (const item of cat.items) {
          menuMap.set(item.id, item);
        }
      }

      const entries: CartEntry[] = [];
      let skippedCount = 0;
      for (const line of sourceLines) {
        const liveItem = menuMap.get(line.menuItemId);
        if (liveItem && liveItem.is_available) {
          entries.push({
            lineKey: buildCartLineKey(liveItem.id, line.notes),
            item: liveItem,
            quantity: line.quantity,
            notes: line.notes,
          });
        } else {
          skippedCount += 1;
        }
      }

      if (entries.length === 0) {
        flashToast("آیتم‌های سفارش قبلی در حال حاضر موجود نیستند");
        return;
      }

      replaceCart(entries);
      if (skippedCount > 0) {
        flashToast("برخی آیتم‌های ناموجود از سبد حذف شدند");
      }
      handleOpenCheckout();
    } catch (err) {
      setLoadError(formatPersianError(err, "امکان بارگذاری سفارش قبلی نبود؛ دوباره تلاش کنید."));
    } finally {
      setReordering(false);
    }
  };

  const selectCategoryTab = (sectionId: string) => {
    setActiveSection(sectionId);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const renderItemRow = (item: MenuItemOut, index: number) => {
    const qty = itemQuantities[item.id] ?? 0;
    const imgSrc = resolveMediaUrl(item.image_url);
    const disabled = !item.is_available || !canOrder;

    return (
      <motion.article
        key={item.id}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: Math.min(index * 0.025, 0.14), ease: LUX_EASE }}
        className={`group flex items-center gap-4 border-b border-cafe-border/65 py-4 transition-colors duration-300 last:border-b-0 sm:gap-5 sm:py-5 lg:gap-7 lg:py-6 ${
          qty > 0
            ? "-mx-2.5 rounded-2xl bg-[#4E633A]/[0.06] px-2.5 sm:-mx-4 sm:px-4 dark:bg-[#6A843F]/[0.1]"
            : ""
        } ${!item.is_available ? "opacity-55" : ""}`}
      >
        {/* Larger Very-Rounded Drink Photo + Corner Cart Badge */}
        <motion.button
          type="button"
          whileTap={!disabled ? { scale: 0.94 } : undefined}
          disabled={disabled}
          onClick={() => handleDirectAddItem(item)}
          className={`relative h-24 w-24 shrink-0 cursor-pointer overflow-hidden rounded-3xl bg-cafe-well text-right shadow-[0_8px_22px_rgba(28,20,17,0.08)] transition-shadow duration-300 disabled:cursor-default sm:h-28 sm:w-28 lg:h-32 lg:w-32 dark:shadow-[0_10px_26px_rgba(0,0,0,0.4)] ${
            qty > 0
              ? "ring-2 ring-[#4E633A]/65 ring-offset-2 ring-offset-white dark:ring-[#8FB063]/75 dark:ring-offset-[#1C1714]"
              : ""
          }`}
        >
          {imgSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imgSrc}
              alt={item.name}
              className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-cafe-muted">
              <Coffee className="h-8 w-8 lg:h-10 lg:w-10" />
            </div>
          )}

          <AnimatePresence>
            {qty > 0 && (
              <motion.span
                key={`badge-${qty}`}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.5, opacity: 0 }}
                transition={{ type: "spring", stiffness: 360, damping: 22 }}
                className="absolute top-1.5 right-1.5 rounded-xl bg-[#4E633A] px-2 py-0.5 text-[11px] font-black text-[#FAF7F2] shadow-md lg:top-2 lg:right-2 lg:px-2.5 lg:text-xs dark:bg-[#6A843F] dark:text-[#120E0C]"
              >
                {toPersianDigits(qty)}×
              </motion.span>
            )}
          </AnimatePresence>

          {!item.is_available && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#1C1411]/70 backdrop-blur-[1px]">
              <span className="rounded-lg bg-cafe-card px-2.5 py-0.5 text-[11px] font-black text-cafe-fg">
                تمام شد
              </span>
            </div>
          )}
        </motion.button>

        {/* Clean Aligned Text, 1-Line Description, Price & Sage Action */}
        <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch py-1">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-black leading-snug text-cafe-fg sm:text-xl lg:text-2xl">
                {item.name}
              </h3>
              {item.badge && (
                <span className="rounded-md bg-[#4E633A]/14 px-2 py-0.5 text-[10px] font-extrabold text-[#4E633A] lg:text-xs dark:bg-[#6A843F]/20 dark:text-[#A3C277]">
                  {item.badge}
                </span>
              )}
            </div>

            {item.description && (
              <p className="mt-1 line-clamp-1 text-xs font-bold leading-relaxed text-cafe-muted sm:text-sm lg:mt-1.5 lg:text-base">
                {item.description}
              </p>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-base font-black text-cafe-fg sm:text-lg lg:text-xl">
              {formatToman(item.price_toman)}
            </span>

            {!item.is_available ? (
              <span className="text-xs font-bold text-cafe-muted lg:text-sm">ناموجود</span>
            ) : !canOrder ? null : (
              <AnimatePresence mode="wait" initial={false}>
                {qty === 0 ? (
                  <motion.button
                    key="add-btn"
                    type="button"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ duration: 0.18, ease: LUX_EASE }}
                    whileTap={{ scale: 0.93 }}
                    disabled={disabled}
                    onClick={() => handleDirectAddItem(item)}
                    aria-label={`افزودن ${item.name}`}
                    className="inline-flex h-9 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-[#4E633A] px-3 text-[#FAF7F2] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#3F512E] hover:px-4 disabled:cursor-not-allowed disabled:bg-cafe-well disabled:text-cafe-muted lg:h-11 lg:px-4 dark:bg-[#6A843F] dark:hover:bg-[#7A964B]"
                  >
                    <Plus className="h-4 w-4 shrink-0 stroke-[2.5] lg:h-5 lg:w-5" />
                    <span className="max-w-0 overflow-hidden whitespace-nowrap text-xs font-extrabold opacity-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:mr-1.5 group-hover:max-w-20 group-hover:opacity-100 lg:text-sm">
                      افزودن
                    </span>
                  </motion.button>
                ) : (
                  <motion.div
                    key="stepper"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.2, ease: LUX_EASE }}
                    className="flex items-center gap-1.5 rounded-xl border border-cafe-border bg-cafe-well p-1 lg:gap-2 lg:p-1.5"
                  >
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => handleDirectAddItem(item)}
                      aria-label="افزودن یک عدد دیگر"
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-[#4E633A] text-[#FAF7F2] transition hover:opacity-90 lg:h-8 lg:w-8 dark:bg-[#6A843F]"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[2.5] lg:h-4 lg:w-4" />
                    </motion.button>

                    <div className="relative flex h-6 min-w-5 items-center justify-center overflow-hidden lg:min-w-6">
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={qty}
                          initial={{ y: 8, opacity: 0 }}
                          animate={{ y: 0, opacity: 1 }}
                          exit={{ y: -8, opacity: 0 }}
                          transition={{ duration: 0.16, ease: LUX_EASE }}
                          className="text-xs font-black text-cafe-fg lg:text-sm"
                        >
                          {toPersianDigits(qty)}
                        </motion.span>
                      </AnimatePresence>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => decrement(item.id)}
                      aria-label="کاهش تعداد"
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-cafe-border bg-cafe-card text-cafe-fg transition hover:border-cafe-accent lg:h-8 lg:w-8"
                    >
                      <Minus className="h-3.5 w-3.5 stroke-[2.5] lg:h-4 lg:w-4" />
                    </motion.button>
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>
        </div>
      </motion.article>
    );
  };

  const wifiSsid = typeof siteInfo?.extra?.wifi_ssid === "string" ? siteInfo.extra.wifi_ssid : "";
  const wifiPassword =
    typeof siteInfo?.extra?.wifi_password === "string" ? siteInfo.extra.wifi_password : "";
  const cafeLogoSrc = resolveMediaUrl(siteInfo?.logo_url);

  const activeFirstItemName = activeOrder?.items[0]
    ? getBaseItemDisplayName(activeOrder.items[0].item_name_snapshot)
    : "سفارش";
  const activeOrderAllBakery = Boolean(
    activeOrder &&
      activeOrder.items.length > 0 &&
      activeOrder.items.every((i) =>
        /کیک|کروسان|شیرینی|کوکی|دسر|براونی|تارت|چیزکیک/.test(i.item_name_snapshot),
      ),
  );
  const activeOrderHasCold = Boolean(
    activeOrder &&
      activeOrder.items.some((i) =>
        /آیس|کلد|سرد|یخ|شیک|اسموتی|لیموناد|موهیتو/.test(i.item_name_snapshot),
      ),
  );

  return (
    <div
      className={`min-h-screen bg-[#FAF9F6] text-cafe-fg transition-colors duration-300 dark:bg-[#14110F] ${
        totalCount > 0 ? "pb-52" : "pb-36"
      }`}
    >
      {/* Clean Minimal Menu Header (Larger on Laptop) */}
      <header className="border-b border-cafe-border/80 bg-white/85 backdrop-blur-md transition-colors duration-300 dark:bg-[#1A1512]/90">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3.5 py-3.5 sm:gap-3 sm:px-6 sm:py-4 lg:max-w-4xl lg:px-8 lg:py-5">
          <div className="flex shrink-0 items-center gap-2 text-right sm:gap-3 lg:gap-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#4E633A] text-[#FAF7F2] sm:h-11 sm:w-11 lg:h-13 lg:w-13 dark:bg-[#6A843F] dark:text-[#120E0C]">
              {cafeLogoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={cafeLogoSrc} alt={cafeTitle} className="h-full w-full object-cover" />
              ) : (
                <Coffee className="h-4.5 w-4.5 sm:h-5 sm:w-5 lg:h-6 lg:w-6" />
              )}
            </div>
            <div>
              <h1 className="whitespace-nowrap text-base font-black tracking-tight text-cafe-fg sm:text-2xl lg:text-3xl">
                {cafeTitle}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {(catalogMode || showBioLink) && (
              <Link
                href="/"
                title="بازگشت به صفحه بیو و ویترین کافه"
                aria-label="بازگشت به ویترین کافه"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-cafe-border bg-cafe-well px-2.5 text-[11px] font-black text-cafe-fg transition hover:border-cafe-accent sm:px-3 sm:text-xs"
              >
                <ArrowRight className="h-3.5 w-3.5 text-cafe-accent" />
                <span className={catalogMode ? "" : "hidden sm:inline"}>ویترین کافه</span>
              </Link>
            )}

            {!catalogMode && (
              <>
                {!loading && bundle?.table && !bundle.can_order_now && (
                  <div className="inline-flex h-9 items-center gap-1 rounded-xl bg-rose-50 px-2.5 text-[11px] font-black text-rose-900 ring-1 ring-rose-200/80 sm:px-3 sm:text-xs dark:bg-rose-950/60 dark:text-rose-200 dark:ring-rose-800/50">
                    <span>سفارش‌گیری بسته</span>
                  </div>
                )}

                {!loading && bundle?.table && bundle.can_order_now && (
                  <motion.button
                    type="button"
                    whileHover={waiterCooldownSec > 0 ? undefined : { y: -1 }}
                    whileTap={waiterCooldownSec > 0 ? undefined : { scale: 0.95 }}
                    disabled={waiterCooldownSec > 0}
                    onClick={() => setWaiterOpen(true)}
                    title={waiterCooldownSec > 0 ? "درخواست ثبت شد" : "صدا زدن سالن‌دار"}
                    aria-label={waiterCooldownSec > 0 ? "درخواست سالن‌دار ثبت شد" : "صدا زدن سالن‌دار"}
                    className={`group inline-flex h-9 items-center justify-center rounded-xl text-[11px] font-black transition-all duration-200 sm:text-xs lg:h-10 lg:text-sm ${
                      waiterCooldownSec > 0
                        ? "w-9 cursor-default bg-[#4E633A] px-0 text-[#FAF7F2] lg:w-10 dark:bg-[#6A843F]"
                        : "cursor-pointer gap-1.5 border border-[#4E633A]/35 bg-[#4E633A]/10 px-3 text-[#4E633A] hover:bg-[#4E633A] hover:text-[#FAF7F2] sm:px-3.5 lg:px-4 dark:border-[#6A843F]/45 dark:bg-[#6A843F]/18 dark:text-[#A3C277] dark:hover:bg-[#6A843F] dark:hover:text-[#120E0C]"
                    }`}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {waiterCooldownSec > 0 ? (
                        <motion.span
                          key="waiter-check"
                          initial={{ scale: 0.45, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.45, opacity: 0 }}
                          transition={{ duration: 0.18, ease: LUX_EASE }}
                          className="inline-flex items-center justify-center"
                        >
                          <Check className="h-4 w-4 stroke-[2.6]" />
                        </motion.span>
                      ) : (
                        <motion.span
                          key="waiter-call"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.16 }}
                          className="inline-flex items-center gap-1.5"
                        >
                          <ConciergeBellIcon className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 lg:h-4.5 lg:w-4.5" />
                          <span>سالن‌دار</span>
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </motion.button>
                )}
              </>
            )}

            <CafeThemeToggle className="bg-cafe-well" />
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.22, ease: LUX_EASE }}
            className="fixed inset-x-0 top-4 z-50 mx-auto w-fit rounded-2xl bg-cafe-cta px-5 py-3 text-xs font-black text-cafe-cta-fg shadow-lg"
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sticky Category Filter Bar ("همه" + Category Tabs with Sage Green Active State) */}
      {!loading && bundle && (
        <nav className="sticky top-0 z-20 border-b border-cafe-border/80 bg-[#FAF9F6]/92 backdrop-blur-xl transition-colors duration-300 dark:bg-[#14110F]/92">
          <div className="no-scrollbar mx-auto flex max-w-2xl items-center gap-1.5 overflow-x-auto px-4 py-3 sm:px-6 lg:max-w-4xl lg:gap-2.5 lg:px-8 lg:py-4">
            <button
              ref={(el) => {
                pillRefs.current["all"] = el;
              }}
              type="button"
              onClick={() => selectCategoryTab("all")}
              className={`relative shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs font-extrabold transition-colors duration-200 sm:text-sm lg:px-5 lg:py-2.5 lg:text-base ${
                activeSection === "all"
                  ? "text-[#FAF7F2]"
                  : "text-cafe-muted hover:text-cafe-fg"
              }`}
            >
              {activeSection === "all" && (
                <motion.span
                  layoutId="activeCategoryTab"
                  transition={{ duration: 0.28, ease: LUX_EASE }}
                  className="absolute inset-0 -z-10 rounded-xl bg-[#4E633A] dark:bg-[#6A843F]"
                />
              )}
              <span>همه</span>
            </button>

            {bundle.featured_items.length > 0 && (
              <button
                ref={(el) => {
                  pillRefs.current["featured"] = el;
                }}
                type="button"
                onClick={() => selectCategoryTab("featured")}
                className={`relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors duration-200 sm:text-sm lg:px-5 lg:py-2.5 lg:text-base ${
                  activeSection === "featured"
                    ? "text-[#FAF7F2]"
                    : "text-cafe-muted hover:text-cafe-fg"
                }`}
              >
                {activeSection === "featured" && (
                  <motion.span
                    layoutId="activeCategoryTab"
                    transition={{ duration: 0.28, ease: LUX_EASE }}
                    className="absolute inset-0 -z-10 rounded-xl bg-[#4E633A] dark:bg-[#6A843F]"
                  />
                )}
                <Sparkles
                  className={`h-3.5 w-3.5 lg:h-4 lg:w-4 ${
                    activeSection === "featured"
                      ? "text-[#FAF7F2]"
                      : "text-[#4E633A] dark:text-[#8FB063]"
                  }`}
                />
                <span>ویژه</span>
              </button>
            )}

            {bundle.categories.map(({ category, items }) => {
              if (items.length === 0) {
                return null;
              }
              const isActive = activeSection === category.id;
              return (
                <button
                  key={category.id}
                  ref={(el) => {
                    pillRefs.current[category.id] = el;
                  }}
                  type="button"
                  onClick={() => selectCategoryTab(category.id)}
                  className={`relative shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs font-extrabold transition-colors duration-200 sm:text-sm lg:px-5 lg:py-2.5 lg:text-base ${
                    isActive ? "text-[#FAF7F2]" : "text-cafe-muted hover:text-cafe-fg"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeCategoryTab"
                      transition={{ duration: 0.28, ease: LUX_EASE }}
                      className="absolute inset-0 -z-10 rounded-xl bg-[#4E633A] dark:bg-[#6A843F]"
                    />
                  )}
                  <span>{category.title}</span>
                </button>
              );
            })}
            <div className="w-4 shrink-0" aria-hidden="true" />
          </div>
        </nav>
      )}

      {/* Main Content: Clean Single-Column Unified Editorial List (Larger on Laptop) */}
      <div className="mx-auto max-w-2xl px-4 pt-6 sm:px-6 lg:max-w-4xl lg:px-8 lg:pt-8">
        {loadError && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-extrabold text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => {
                if (catalogMode) {
                  void loadData(null, null);
                } else if (qrToken) {
                  void loadData(qrToken, null);
                } else if (tableRef) {
                  void loadData(null, tableRef);
                } else {
                  void loadData(readActiveQrToken(), null);
                }
              }}
              className="shrink-0 cursor-pointer rounded-xl bg-rose-800 px-3 py-1.5 text-[11px] font-black text-white transition hover:opacity-90 dark:bg-rose-700"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {/* Creative Receipt-Style Quick Reorder Strip ("دوباره همون همیشگی؟") */}
        {lastOrder && canOrder && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: LUX_EASE }}
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cafe-border/80 border-r-4 border-r-[#4E633A] bg-white/85 px-4 py-3.5 shadow-[0_8px_24px_rgba(28,20,17,0.04)] sm:px-5 lg:py-4 dark:border-r-[#6A843F] dark:bg-[#1C1714]/88"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4E633A]/12 text-[#4E633A] lg:h-10 lg:w-10 dark:bg-[#6A843F]/20 dark:text-[#A3C277]">
                <Coffee className="h-4 w-4 lg:h-5 lg:w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black text-cafe-fg lg:text-sm">
                  دوباره همون همیشگی؟
                </p>
                {lastOrder.items && lastOrder.items.length > 0 ? (
                  <p className="mt-1 text-xs font-bold leading-relaxed text-cafe-muted lg:text-sm">
                    {lastOrder.items
                      .map(
                        (line) =>
                          `${toPersianDigits(line.quantity)}× ${line.name}${
                            line.notes ? ` (${line.notes})` : ""
                          }`,
                      )
                      .join(" · ")}
                  </p>
                ) : lastOrder.summaryText ? (
                  <p className="mt-1 text-xs font-bold text-cafe-muted lg:text-sm">
                    {lastOrder.summaryText}
                  </p>
                ) : null}
              </div>
            </div>

            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              disabled={reordering}
              onClick={() => void handleQuickReorder()}
              className="group inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#4E633A] px-4 py-2.5 text-xs font-black text-[#FAF7F2] transition hover:opacity-92 disabled:opacity-50 lg:px-5 lg:py-3 lg:text-sm dark:bg-[#6A843F] dark:text-[#120E0C]"
            >
              <RotateCcw className="h-3.5 w-3.5 transition-transform duration-300 group-hover:-rotate-90 lg:h-4 lg:w-4" />
              <span>{reordering ? "در حال آماده‌سازی..." : "تکرار سفارش"}</span>
            </motion.button>
          </motion.div>
        )}

        <main className="space-y-8 lg:space-y-10">
          {loading ? (
            <div className="rounded-3xl border border-cafe-border/70 bg-white/85 px-4 sm:px-6 lg:px-9 dark:bg-[#1C1714]/85">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-4 border-b border-cafe-border/65 py-5 last:border-b-0 sm:gap-5 sm:py-6 lg:gap-7"
                >
                  <div className="h-24 w-24 animate-pulse rounded-3xl bg-cafe-well sm:h-28 sm:w-28 lg:h-32 lg:w-32" />
                  <div className="flex-1 space-y-2.5">
                    <div className="h-5 w-40 animate-pulse rounded bg-cafe-well" />
                    <div className="h-3.5 w-60 animate-pulse rounded bg-cafe-well" />
                  </div>
                </div>
              ))}
            </div>
          ) : !bundle || bundle.categories.length === 0 ? (
            <div className="rounded-3xl border border-cafe-border bg-white/85 p-14 text-center dark:bg-[#1C1714]/85">
              <Coffee className="mx-auto h-10 w-10 text-cafe-muted" />
              <p className="mt-3 text-base font-black text-cafe-fg">منو خالی است</p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: LUX_EASE }}
                className="space-y-8 lg:space-y-10"
              >
                {activeSection === "featured" && bundle.featured_items.length > 0 && (
                  <section className="rounded-3xl border border-cafe-border/75 bg-white/85 px-4 pt-5 pb-2 shadow-[0_10px_32px_rgba(28,20,17,0.04)] sm:px-6 lg:px-9 lg:pt-7 dark:bg-[#1C1714]/88 dark:shadow-[0_14px_36px_rgba(0,0,0,0.35)]">
                    <div className="mb-1 flex items-center gap-2.5 border-b border-cafe-border pb-3">
                      <span className="h-5 w-1 rounded-sm bg-[#4E633A] dark:bg-[#8FB063]" />
                      <h2 className="text-lg font-black text-cafe-fg sm:text-xl lg:text-2xl">
                        پیشنهاد ویژه باریستا
                      </h2>
                    </div>
                    <div>
                      {bundle.featured_items.map((item, idx) => renderItemRow(item, idx))}
                    </div>
                  </section>
                )}

                {bundle.categories
                  .filter(
                    ({ category, items }) =>
                      items.length > 0 &&
                      (activeSection === "all" || activeSection === category.id),
                  )
                  .map(({ category, items }) => (
                    <section
                      key={category.id}
                      id={`sec-${category.id}`}
                      className="rounded-3xl border border-cafe-border/75 bg-white/85 px-4 pt-5 pb-2 shadow-[0_10px_32px_rgba(28,20,17,0.04)] sm:px-6 lg:px-9 lg:pt-7 dark:bg-[#1C1714]/88 dark:shadow-[0_14px_36px_rgba(0,0,0,0.35)]"
                    >
                      <div className="mb-1 flex items-center gap-2.5 border-b border-cafe-border pb-3">
                        <span className="h-5 w-1 rounded-sm bg-[#4E633A] dark:bg-[#8FB063]" />
                        <h2 className="text-lg font-black text-cafe-fg sm:text-xl lg:text-2xl">
                          {category.title}
                        </h2>
                      </div>
                      <div>
                        {items.map((item, idx) => renderItemRow(item, idx))}
                      </div>
                    </section>
                  ))}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* Floating Bottom Live KDS Status + Bio Guide / Cart Dock (Floating on Laptop Too, Larger Sizing) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3.5 z-30 px-4 lg:bottom-5">
        <div className="pointer-events-auto mx-auto max-w-2xl space-y-2 lg:max-w-2xl">
          <AnimatePresence>
            {activeOrder && activeOrder.status !== "cancelled" && (
              <motion.div
                initial={{ y: 24, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 24, opacity: 0 }}
                transition={{ duration: 0.28, ease: LUX_EASE }}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-[0_14px_34px_rgba(28,20,17,0.14)] backdrop-blur-xl lg:px-5 lg:py-3.5 ${
                  activeOrder.status === "ready"
                    ? "border-[#4E633A] bg-[#4E633A] text-[#FAF7F2] dark:border-[#6A843F] dark:bg-[#6A843F] dark:text-[#120E0C]"
                    : activeOrder.status === "preparing"
                      ? "border-[#4E633A]/40 bg-white/92 text-cafe-fg dark:border-[#8FB063]/45 dark:bg-[#1C1714]/92"
                      : "border-cafe-border bg-white/92 text-cafe-fg dark:bg-[#1C1714]/92"
                }`}
              >
                <Link
                  href={`/orders/${activeOrder.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2.5 lg:gap-3"
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl lg:h-10 lg:w-10 ${
                      activeOrder.status === "ready"
                        ? "bg-[#FAF7F2]/20 text-[#FAF7F2] dark:bg-[#120E0C]/15 dark:text-[#120E0C]"
                        : activeOrder.status === "preparing"
                          ? "bg-[#4E633A]/14 text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]"
                          : "bg-cafe-well text-cafe-fg"
                    }`}
                  >
                    {activeOrder.status === "preparing" ? (
                      <Flame className="h-4 w-4 animate-pulse lg:h-5 lg:w-5" />
                    ) : activeOrder.status === "ready" ? (
                      <Sparkles className="h-4 w-4 animate-pulse lg:h-5 lg:w-5" />
                    ) : (
                      <Clock className="h-4 w-4 lg:h-5 lg:w-5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black sm:text-sm lg:text-base">
                      {activeOrder.status === "placed" &&
                        "سفارش به پیشخوان باریستا رسید"}
                      {activeOrder.status === "preparing" &&
                        (activeOrderAllBakery
                          ? `در حال بشقاب‌چینی ${activeFirstItemName} تازه شما...`
                          : activeOrderHasCold
                            ? `باریستا مشغول آماده کردن ${activeFirstItemName} خنک شماست...`
                            : `آسیاب تازه و عصاره‌گیری ${activeFirstItemName} شما...`)}
                      {activeOrder.status === "ready" &&
                        `سفارش ${toPersianDigits(activeOrder.table_name_snapshot)} آماده است! به سمت میز شما می‌آید`}
                      {activeOrder.status === "delivered" && "سفارش تحویل شد · نوش جان!"}
                    </p>
                    <p
                      className={`text-[11px] font-bold tabular-nums lg:text-xs ${
                        activeOrder.status === "ready"
                          ? "text-[#FAF7F2]/85 dark:text-[#120E0C]/80"
                          : "text-cafe-muted"
                      }`}
                    >
                      کد {toPersianDigits(activeOrder.order_number)}
                      {activeOrder.estimated_prep_minutes &&
                      (activeOrder.status === "placed" || activeOrder.status === "preparing")
                        ? ` · حدود ${toPersianDigits(activeOrder.estimated_prep_minutes)} دقیقه`
                        : " · مشاهده وضعیت زنده"}
                    </p>
                  </div>
                </Link>

                {activeOrder.status === "delivered" && (
                  <button
                    type="button"
                    onClick={() => setActiveOrder(null)}
                    aria-label="بستن نوار وضعیت"
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-cafe-well text-cafe-fg"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {totalCount > 0 &&
              canOrder &&
              smartUpsellItems.length > 0 &&
              !upsellDismissed &&
              !sheetOpen && (
                <motion.div
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 14, opacity: 0 }}
                  transition={{ duration: 0.22, ease: LUX_EASE }}
                  className="rounded-2xl border border-cafe-border/80 bg-white/88 px-3.5 py-2.5 shadow-[0_12px_30px_rgba(28,20,17,0.1)] backdrop-blur-xl dark:bg-[#1C1714]/90 dark:shadow-[0_14px_34px_rgba(0,0,0,0.48)]"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[11px] font-black text-cafe-fg sm:text-xs">
                      <Sparkles className="h-3.5 w-3.5 text-[#4E633A] dark:text-[#A3C277]" />
                      <span>{upsellHeading}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setUpsellDismissed(true)}
                      aria-label="بستن پیشنهاد"
                      className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-cafe-muted transition hover:bg-cafe-well hover:text-cafe-fg"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="no-scrollbar flex items-center gap-2 overflow-x-auto sm:grid sm:grid-cols-2">
                    {smartUpsellItems.map((upItem) => {
                      const upImg = resolveMediaUrl(upItem.image_url);
                      return (
                        <button
                          key={upItem.id}
                          type="button"
                          onClick={() => {
                            increment(upItem);
                            flashToast(`${upItem.name} به سبد اضافه شد`);
                          }}
                          className="group flex min-w-[205px] shrink-0 cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2 py-1.5 text-right transition hover:bg-[#4E633A]/[0.07] sm:min-w-0 dark:hover:bg-[#6A843F]/15"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl bg-cafe-well">
                              {upImg ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={upImg}
                                  alt={upItem.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-cafe-muted">
                                  <Coffee className="h-4 w-4" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-black text-cafe-fg">
                                {toPersianDigits(upItem.name)}
                              </p>
                              <p className="text-[11px] font-bold tabular-nums text-cafe-muted">
                                {formatToman(upItem.price_toman)}
                              </p>
                            </div>
                          </div>

                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#4E633A] text-[#FAF7F2] transition group-hover:scale-105 dark:bg-[#6A843F] dark:text-[#120E0C]">
                            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
          </AnimatePresence>

          <AnimatePresence>
            {totalCount > 0 && canOrder && (
              <motion.button
                type="button"
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.25, ease: LUX_EASE }}
                onClick={handleOpenCheckout}
                className="flex w-full cursor-pointer items-center justify-between rounded-2xl border border-white/20 bg-[#4E633A]/92 px-4 py-3 text-[#FAF7F2] shadow-[0_16px_38px_rgba(28,20,17,0.28)] backdrop-blur-2xl backdrop-saturate-150 sm:px-5 sm:py-3.5 lg:px-6 lg:py-4 dark:border-[#A3C277]/35 dark:bg-[#6A843F]/92 dark:text-[#120E0C] dark:shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
              >
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <div className="flex items-center -space-x-2 space-x-reverse">
                    {cartEntries.slice(0, 3).map(({ lineKey, item }) => {
                      const thumb = resolveMediaUrl(item.image_url);
                      return (
                        <div
                          key={lineKey}
                          className="h-8 w-8 overflow-hidden rounded-xl border-2 border-[#4E633A] bg-cafe-well sm:h-9 sm:w-9 dark:border-[#6A843F]"
                        >
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-cafe-muted">
                              <Coffee className="h-3.5 w-3.5" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <motion.span
                      key={totalCount}
                      initial={{ scale: 0.8 }}
                      animate={{ scale: 1 }}
                      className="flex h-6 min-w-6 items-center justify-center rounded-lg bg-[#FAF7F2]/20 px-1.5 text-xs font-black text-[#FAF7F2] dark:bg-[#120E0C]/20 dark:text-[#120E0C]"
                    >
                      {toPersianDigits(totalCount)}
                    </motion.span>
                    <span className="text-sm font-black lg:text-base">تکمیل سفارش</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-sm font-black lg:text-base">
                  <span>{formatToman(subtotalToman)}</span>
                  <ShoppingBag className="h-4 w-4 lg:h-5 lg:w-5" />
                </div>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Creative Waiter Call Modal (#1) */}
      <AnimatePresence>
        {waiterOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setWaiterOpen(false)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
          >
            <motion.div
              initial={{ y: 32, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 24, opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.24, ease: LUX_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-3xl border border-cafe-border bg-[#FAF9F6] p-5 text-cafe-fg shadow-2xl sm:rounded-3xl sm:p-6 dark:bg-[#181411]"
            >
              <div className="mb-4 flex items-start justify-between gap-3 border-b border-dashed border-cafe-border pb-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-black text-cafe-fg lg:text-lg">
                      صدا زدن سالن‌دار
                    </h3>
                    {bundle?.table?.name && (
                      <span className="rounded-lg bg-[#4E633A]/12 px-2 py-0.5 text-[11px] font-black text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]">
                        {toPersianDigits(bundle.table.name)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] font-bold text-cafe-muted">
                    سالن‌دار در کمترین زمان کنار میز شماست
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWaiterOpen(false)}
                  aria-label="بستن"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-white text-cafe-fg transition hover:border-[#4E633A] dark:bg-[#221C18]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                {(
                  [
                    {
                      key: "water_napkin",
                      label: "درخواست آب / دستمال",
                      desc: "سرو سریع آب خنک یا دستمال",
                      icon: Droplets,
                    },
                    {
                      key: "card_reader",
                      label: "تسویه حساب سر میز",
                      desc: "آوردن دستگاه پوز به میز شما",
                      icon: CreditCard,
                    },
                    {
                      key: "staff",
                      label: "سوال درباره منو",
                      desc: "راهنمایی باریستا برای انتخاب بهتر",
                      icon: MessageCircle,
                    },
                  ] as {
                    key: WaiterCallReason;
                    label: string;
                    desc: string;
                    icon: typeof Droplets;
                  }[]
                ).map((opt) => {
                  const OptionIcon = opt.icon;
                  return (
                    <motion.button
                      key={opt.key}
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      disabled={callingWaiter || waiterCooldownSec > 0}
                      onClick={() => void handleCallWaiter(opt.key)}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-cafe-border/85 bg-white px-4 py-3.5 text-right transition hover:border-[#4E633A] hover:bg-[#4E633A]/[0.05] disabled:opacity-50 dark:bg-[#1F1A16] dark:hover:border-[#8FB063] dark:hover:bg-[#6A843F]/12"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4E633A]/12 text-[#4E633A] transition group-hover:scale-105 group-hover:bg-[#4E633A] group-hover:text-[#FAF7F2] dark:bg-[#6A843F]/20 dark:text-[#A3C277] dark:group-hover:bg-[#6A843F] dark:group-hover:text-[#120E0C]">
                          <OptionIcon className="h-4.5 w-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-black text-cafe-fg sm:text-sm">
                            {opt.label}
                          </p>
                          <p className="mt-0.5 text-[10px] font-bold text-cafe-muted sm:text-[11px]">
                            {opt.desc}
                          </p>
                        </div>
                      </div>
                      <ConciergeBellIcon className="h-4 w-4 shrink-0 text-[#4E633A] transition-transform group-hover:-translate-y-0.5 dark:text-[#A3C277]" />
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Creative Café Ticket Checkout Sheet (Unified Mobile & Desktop) */}
      <AnimatePresence>
        {sheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setSheetOpen(false)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[3px] sm:items-center sm:p-4"
          >
            <motion.div
              initial={{ y: 36, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 28, opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.28, ease: LUX_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-cafe-border bg-[#FAF9F6] p-5 text-cafe-fg shadow-2xl sm:rounded-3xl sm:p-6 dark:bg-[#181411]"
            >
              {/* Live Ticket Header: Table Name + Prep Time Estimate */}
              <div className="mb-4 flex items-start justify-between gap-3 border-b border-dashed border-cafe-border pb-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-black text-cafe-fg">فیش سفارش</h2>
                    {bundle?.table?.name && (
                      <span className="rounded-lg bg-[#4E633A]/12 px-2.5 py-0.5 text-[11px] font-black text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]">
                        {toPersianDigits(bundle.table.name)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-cafe-muted">
                    <Clock className="h-3.5 w-3.5 text-[#4E633A] dark:text-[#A3C277]" />
                    <span>آماده‌سازی حدود {toPersianDigits("8 تا 12")} دقیقه</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label="بستن"
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-white text-cafe-fg transition hover:border-cafe-accent dark:bg-[#221C18]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Clean Item Rows with Rounded Thumbnails */}
              <div className="divide-y divide-cafe-border/70 rounded-2xl border border-cafe-border/80 bg-white px-3.5 dark:bg-[#1F1A16]">
                {cartEntries.map(({ lineKey, item, quantity, notes }) => {
                  const rowImg = resolveMediaUrl(item.image_url);
                  return (
                    <div key={lineKey} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-cafe-well">
                          {rowImg ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={rowImg}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-cafe-muted">
                              <Coffee className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-cafe-fg">{item.name}</p>
                          {notes && (
                            <p className="mt-0.5 truncate text-[11px] font-extrabold text-cafe-accent">
                              {notes}
                            </p>
                          )}
                          <p className="mt-0.5 text-xs font-extrabold tabular-nums text-cafe-muted">
                            {formatToman(item.price_toman * quantity)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 rounded-xl border border-cafe-border bg-cafe-well p-1">
                        <button
                          type="button"
                          onClick={() => incrementLine(lineKey)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-[#4E633A] text-[#FAF7F2] transition hover:opacity-90 dark:bg-[#6A843F] dark:text-[#120E0C]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-5 text-center text-xs font-black text-cafe-fg">
                          {toPersianDigits(quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => decrementLine(lineKey)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-white text-cafe-fg transition hover:bg-cafe-card dark:bg-[#2A231E]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Required Customer Name & Mobile Phone */}
              <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="نام و نام خانوادگی *"
                  className="w-full rounded-xl border border-cafe-border bg-white px-3.5 py-2.5 text-xs font-bold text-cafe-fg outline-none focus:border-[#4E633A] dark:bg-[#1F1A16] dark:focus:border-[#8FB063]"
                />
                <input
                  dir="ltr"
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(toPersianDigits(e.target.value))}
                  placeholder="شماره موبایل * (09...)"
                  className="w-full rounded-xl border border-cafe-border bg-white px-3.5 py-2.5 text-left text-xs font-bold text-cafe-fg outline-none focus:border-[#4E633A] dark:bg-[#1F1A16] dark:focus:border-[#8FB063]"
                />
              </div>

              {/* Collapsible Discount Code Drawer */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setDiscountDrawerOpen((prev) => !prev)}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-extrabold text-[#4E633A] transition hover:opacity-80 dark:text-[#A3C277]"
                >
                  <Tag className="h-3.5 w-3.5" />
                  <span>
                    {appliedDiscount?.valid
                      ? `کد تخفیف (${appliedDiscount.code}) اعمال شد`
                      : "کد تخفیف دارید؟"}
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {(discountDrawerOpen || Boolean(appliedDiscount)) && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: LUX_EASE }}
                      className="overflow-hidden"
                    >
                      <div className="mt-2 flex gap-1.5">
                        <div className="relative flex-1">
                          <Tag className="pointer-events-none absolute top-3 right-3 h-3.5 w-3.5 text-cafe-muted" />
                          <input
                            dir="ltr"
                            type="text"
                            value={discountInput}
                            onChange={(e) => setDiscountInput(e.target.value.toUpperCase())}
                            placeholder="کد تخفیف"
                            className="w-full rounded-xl border border-cafe-border bg-white py-2.5 pr-8 pl-2.5 text-left text-xs font-black text-cafe-fg outline-none focus:border-[#4E633A] dark:bg-[#1F1A16] dark:focus:border-[#8FB063]"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={discountBusy || !discountInput.trim()}
                          onClick={handleApplyDiscount}
                          className="cursor-pointer rounded-xl border border-cafe-border bg-white px-4 text-xs font-black text-cafe-fg transition hover:border-[#4E633A] disabled:opacity-45 dark:bg-[#1F1A16]"
                        >
                          {discountBusy ? "..." : "اعمال"}
                        </button>
                      </div>

                      {appliedDiscount && (
                        <p
                          className={`mt-1.5 text-xs font-extrabold ${
                            appliedDiscount.valid
                              ? "text-[#4E633A] dark:text-[#A3C277]"
                              : "text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {appliedDiscount.message}
                        </p>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Interactive Visual Payment Method Cards with Animated Highlight */}
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("online")}
                  className={`relative flex cursor-pointer flex-col items-start gap-1.5 overflow-hidden rounded-2xl border p-3.5 text-right transition ${
                    paymentMethod === "online"
                      ? "border-[#4E633A] bg-[#4E633A]/10 dark:border-[#8FB063] dark:bg-[#6A843F]/18"
                      : "border-cafe-border bg-white hover:border-[#4E633A]/45 dark:bg-[#1F1A16]"
                  }`}
                >
                  {paymentMethod === "online" && (
                    <motion.span
                      layoutId="activePaymentCard"
                      transition={{ duration: 0.25, ease: LUX_EASE }}
                      className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-[#4E633A]/50 dark:ring-[#8FB063]/50"
                    />
                  )}
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-cafe-fg">
                      <CreditCard className="h-4 w-4 text-[#4E633A] dark:text-[#A3C277]" />
                      <span>پرداخت آنلاین</span>
                    </span>
                    {paymentMethod === "online" && (
                      <Check className="h-4 w-4 stroke-[3] text-[#4E633A] dark:text-[#A3C277]" />
                    )}
                  </div>
                  <p className="text-[10px] font-bold leading-relaxed text-cafe-muted">
                    تسویه سریع و ارسال مستقیم به باریستا
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod("pay_at_table")}
                  className={`relative flex cursor-pointer flex-col items-start gap-1.5 overflow-hidden rounded-2xl border p-3.5 text-right transition ${
                    paymentMethod === "pay_at_table"
                      ? "border-[#4E633A] bg-[#4E633A]/10 dark:border-[#8FB063] dark:bg-[#6A843F]/18"
                      : "border-cafe-border bg-white hover:border-[#4E633A]/45 dark:bg-[#1F1A16]"
                  }`}
                >
                  {paymentMethod === "pay_at_table" && (
                    <motion.span
                      layoutId="activePaymentCard"
                      transition={{ duration: 0.25, ease: LUX_EASE }}
                      className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-[#4E633A]/50 dark:ring-[#8FB063]/50"
                    />
                  )}
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-cafe-fg">
                      <HandCoins className="h-4 w-4 text-[#4E633A] dark:text-[#A3C277]" />
                      <span>پرداخت سر میز</span>
                    </span>
                    {paymentMethod === "pay_at_table" && (
                      <Check className="h-4 w-4 stroke-[3] text-[#4E633A] dark:text-[#A3C277]" />
                    )}
                  </div>
                  <p className="text-[10px] font-bold leading-relaxed text-cafe-muted">
                    کارت‌خوان یا نقدی هنگام تحویل سفارش
                  </p>
                </button>
              </div>

              {totalDiscountToman > 0 && (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-[#4E633A]/10 px-3.5 py-2 text-xs font-extrabold text-[#4E633A] dark:bg-[#6A843F]/18 dark:text-[#A3C277]">
                  <span>تخفیف ({appliedDiscount?.code})</span>
                  <span>- {formatToman(totalDiscountToman)}</span>
                </div>
              )}

              {orderError && (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-extrabold text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
                  {orderError}
                </div>
              )}

              {/* Smart Live Final CTA Button */}
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                disabled={submittingOrder || cartEntries.length === 0}
                onClick={handleSubmitOrder}
                className="mt-4 flex w-full cursor-pointer items-center justify-between rounded-2xl bg-[#4E633A] px-5 py-4 text-sm font-black text-[#FAF7F2] shadow-[0_14px_30px_rgba(78,99,58,0.28)] transition hover:opacity-95 disabled:opacity-50 dark:bg-[#6A843F] dark:text-[#120E0C]"
              >
                <span>
                  {submittingOrder
                    ? "در حال ثبت سفارش..."
                    : paymentMethod === "online"
                      ? "پرداخت آنلاین"
                      : "ثبت سفارش سر میز"}
                </span>
                <span className="tabular-nums">{formatToman(finalTotalToman)}</span>
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
