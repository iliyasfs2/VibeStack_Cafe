"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Armchair,
  BarChart3,
  Bell,
  Check,
  CheckCheck,
  Clock,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Flame,
  FolderPlus,
  ImagePlus,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquareHeart,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tag,
  Timer,
  Trash2,
  UtensilsCrossed,
  Wifi,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { useAuthStore } from "@/features/auth/store";
import { CafeThemeToggle } from "@/features/cafe/components/cafe-theme-toggle";
import type {
  CafeSalesSummaryOut,
  CafeSettingsOut,
  CafeSiteConfig,
  CategoryOut,
  DiscountOut,
  DiscountType,
  MenuItemOut,
  OrderFeedbackOut,
  OrderOut,
  OrderStatus,
  TableOut,
  WaiterCallOut,
  WaiterCallReason,
} from "@/features/cafe/types";
import { api, formatPersianError } from "@/shared/lib/api-client";
import {
  formatNumberFa,
  formatTehranTime,
  formatToman,
  resolveMediaUrl,
  toPersianDigits,
} from "@/shared/lib/format";
import type { MediaFileOut } from "@/shared/types/api";

type AdminTab = "queue" | "menu" | "tables" | "info";
type ActiveModal =
  | "add_item"
  | "edit_item"
  | "add_category"
  | "discounts"
  | "add_table"
  | "hours"
  | null;

const PRESET_CAFE_ICONS = [
  { label: "لاته", url: "/icons/cafe-latte.svg" },
  { label: "اسپرسو", url: "/icons/cafe-espresso.svg" },
  { label: "آیس‌کافی", url: "/icons/cafe-iced.svg" },
  { label: "دمی V60", url: "/icons/cafe-v60.svg" },
  { label: "کیک و شیرینی", url: "/icons/cafe-pastry.svg" },
  { label: "دمنوش", url: "/icons/cafe-tea.svg" },
] as const;

function buildAutoCategorySlug(title: string, existingSlugs: Set<string>): string {
  const clean = title.trim();
  let base = "";
  if (/اسپرسو|قهوه گرم/.test(clean)) base = "espresso-bar";
  else if (/دمی|وی|کمکس/.test(clean)) base = "brew-bar";
  else if (/سرد|آیس|کلد|خنک/.test(clean)) base = "cold-bar";
  else if (/کیک|شیرینی|کروسان|دسر|کوکی/.test(clean)) base = "bakery";
  else if (/دمنوش|چای|گیاهی/.test(clean)) base = "herbal-tea";
  else if (/صبحانه/.test(clean)) base = "breakfast";
  else if (/اسنک|ساندویچ|غذا/.test(clean)) base = "snacks";
  else if (/شیک|اسموتی/.test(clean)) base = "smoothies";
  else {
    const ascii = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    base = ascii.length >= 2 ? ascii : `category-${existingSlugs.size + 1}`;
  }
  if (!existingSlugs.has(base)) {
    return base;
  }
  const suffix = Date.now().toString(36).slice(-4);
  return `${base}-${suffix}`;
}

const NEXT_STATUS_ACTION: Record<
  Exclude<OrderStatus, "delivered" | "cancelled">,
  { next: OrderStatus; label: string }
> = {
  placed: { next: "preparing", label: "شروع آماده‌سازی" },
  preparing: { next: "ready", label: "آماده سرو سر میز" },
  ready: { next: "delivered", label: "تحویل داده شد" },
};

const STATUS_BADGE: Record<OrderStatus, { text: string; cls: string }> = {
  placed: {
    text: "جدید · ثبت شد",
    cls: "bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200",
  },
  preparing: {
    text: "در حال آماده‌سازی",
    cls: "bg-[#4E633A]/15 text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]",
  },
  ready: {
    text: "آماده سرو",
    cls: "bg-[#4E633A] text-[#FAF7F2] dark:bg-[#6A843F] dark:text-[#120E0C]",
  },
  delivered: {
    text: "تحویل شد",
    cls: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  },
  cancelled: {
    text: "لغو شده",
    cls: "bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200",
  },
};

function getElapsedMinutes(createdAtIso: string, nowMs: number): number {
  const created = new Date(createdAtIso).getTime();
  if (Number.isNaN(created)) {
    return 0;
  }
  return Math.max(0, Math.floor((nowMs - created) / 60_000));
}

const WAITER_REASON_LABEL: Record<WaiterCallReason, string> = {
  water_napkin: "درخواست آب / دستمال",
  card_reader: "تسویه حساب حضوری سر میز",
  staff: "سوال در مورد منو",
};

/** Gentle synthesized 2-note cafe bell chime via Web Audio API (zero external MP3 dependency). */
function playGentleCafeChime(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    for (const [freq, offset] of [
      [587.33, 0],
      [880.0, 0.14],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.6);
    }
  } catch {
    // Ignore autoplay restriction if user hasn't interacted yet
  }
}

export default function CafeManagementPanelPage() {
  const {
    user,
    isInitialized,
    isLoading: authLoading,
    error: authError,
    hydrate,
    login,
    logout,
  } = useAuthStore();

  const [password, setPassword] = useState("");

  const [activeTab, setActiveTab] = useState<AdminTab>("queue");
  const [modal, setModal] = useState<ActiveModal>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [settings, setSettings] = useState<CafeSettingsOut | null>(null);
  const [openTimeInput, setOpenTimeInput] = useState("");
  const [closeTimeInput, setCloseTimeInput] = useState("");

  const [queueOrders, setQueueOrders] = useState<OrderOut[]>([]);
  const [queueFilter, setQueueFilter] = useState<"all" | "placed" | "preparing" | "ready">("all");
  const [checkedOrderLines, setCheckedOrderLines] = useState<Record<string, boolean>>({});
  const [onlyOutOfStock, setOnlyOutOfStock] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [waiterCalls, setWaiterCalls] = useState<WaiterCallOut[]>([]);
  const [feedbacks, setFeedbacks] = useState<OrderFeedbackOut[]>([]);
  const [categories, setCategories] = useState<CategoryOut[]>([]);
  const [items, setItems] = useState<MenuItemOut[]>([]);
  const [discounts, setDiscounts] = useState<DiscountOut[]>([]);
  const [tables, setTables] = useState<TableOut[]>([]);
  const [summary, setSummary] = useState<CafeSalesSummaryOut | null>(null);

  // Cafe Info / Location / Wi-Fi / Logo editor state
  const [infoSiteName, setInfoSiteName] = useState("کافه وایب");
  const [infoTagline, setInfoTagline] = useState("");
  const [infoLogoUrl, setInfoLogoUrl] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [infoPhone, setInfoPhone] = useState("");
  const [infoAddress, setInfoAddress] = useState("");
  const [infoHoursText, setInfoHoursText] = useState("");
  const [infoLat, setInfoLat] = useState("");
  const [infoLng, setInfoLng] = useState("");
  const [infoMapUrl, setInfoMapUrl] = useState("");
  const [infoInstagram, setInfoInstagram] = useState("");
  const [infoWifiSsid, setInfoWifiSsid] = useState("");
  const [infoWifiPass, setInfoWifiPass] = useState("");
  const [infoRoastOrigin, setInfoRoastOrigin] = useState("");
  const [infoHeroRightImage, setInfoHeroRightImage] = useState("");
  const [infoHeroLeftImage, setInfoHeroLeftImage] = useState("");
  const [uploadingHeroRight, setUploadingHeroRight] = useState(false);
  const [uploadingHeroLeft, setUploadingHeroLeft] = useState(false);
  const [infoAmenities, setInfoAmenities] = useState<string[]>([
    "wifi",
    "laptop",
    "outdoor",
    "parking",
  ]);
  const [showWifiFields, setShowWifiFields] = useState(false);
  const [showRoastField, setShowRoastField] = useState(false);
  const [savingInfo, setSavingInfo] = useState(false);
  const [previewQrTable, setPreviewQrTable] = useState<TableOut | null>(null);

  // Menu filtering & search
  const [selectedMenuCatId, setSelectedMenuCatId] = useState<string>("all");
  const [menuSearchQuery, setMenuSearchQuery] = useState("");

  // Modal forms
  const [catTitle, setCatTitle] = useState("");

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemCatId, setItemCatId] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemBadge, setItemBadge] = useState("");
  const [itemFeatured, setItemFeatured] = useState(false);
  const [itemImageUrl, setItemImageUrl] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [discCode, setDiscCode] = useState("");
  const [discType, setDiscType] = useState<DiscountType>("percent");
  const [discValue, setDiscValue] = useState("20");
  const [discMinOrder, setDiscMinOrder] = useState("0");
  const [discMaxUses, setDiscMaxUses] = useState("");

  const [tableName, setTableName] = useState("");
  const [creatingBulk, setCreatingBulk] = useState(false);
  const [reportDays, setReportDays] = useState<1 | 7 | 30>(1);

  // Tables & Sales interactive controls
  const [tableSearchQuery, setTableSearchQuery] = useState("");
  const [tableStatusFilter, setTableStatusFilter] = useState<"all" | "active" | "calling" | "free">("all");
  const [rotatingTableId, setRotatingTableId] = useState<string | null>(null);
  const [copiedTableId, setCopiedTableId] = useState<string | null>(null);
  const [feedbackFilter, setFeedbackFilter] = useState<"all" | "pending" | "great">("all");

  const seenOrderIdsRef = useRef<Set<string> | null>(null);
  const seenCallIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const isAuthorizedStaff = Boolean(user && (user.role === "admin" || user.role === "staff"));

  const populateInfoState = (sc: CafeSiteConfig) => {
    setInfoSiteName(sc.site_name || "کافه وایب");
    setInfoTagline(sc.tagline ?? "");
    setInfoLogoUrl(sc.logo_url ?? "");
    setInfoPhone(sc.phone ?? "");
    setInfoAddress(sc.address ?? "");
    setInfoHoursText(sc.working_hours ?? "");
    setInfoInstagram(sc.social_links?.instagram ?? "");
    setInfoLat(typeof sc.extra?.latitude === "string" ? sc.extra.latitude : "");
    setInfoLng(typeof sc.extra?.longitude === "string" ? sc.extra.longitude : "");
    setInfoMapUrl(typeof sc.extra?.map_url === "string" ? sc.extra.map_url : "");
    setInfoWifiSsid(typeof sc.extra?.wifi_ssid === "string" ? sc.extra.wifi_ssid : "");
    setInfoWifiPass(typeof sc.extra?.wifi_password === "string" ? sc.extra.wifi_password : "");
    setInfoRoastOrigin(typeof sc.extra?.roast_origin === "string" ? sc.extra.roast_origin : "");
    setInfoHeroRightImage(
      typeof sc.extra?.hero_right_image === "string" ? sc.extra.hero_right_image : "",
    );
    setInfoHeroLeftImage(
      typeof sc.extra?.hero_left_image === "string" ? sc.extra.hero_left_image : "",
    );
    if (Array.isArray(sc.extra?.amenities)) {
      setInfoAmenities(sc.extra.amenities.filter((x): x is string => typeof x === "string"));
    }
  };

  const loadAllAdminData = useCallback(async () => {
    try {
      const [cfg, q, calls, fbs, cats, menuItems, discs, tbls, rep, siteCfg] = await Promise.all([
        api.get<CafeSettingsOut>("/api/v1/admin/cafe/settings"),
        api.get<OrderOut[]>("/api/v1/admin/cafe/orders/queue"),
        api.get<WaiterCallOut[]>("/api/v1/admin/cafe/waiter-calls"),
        api.get<OrderFeedbackOut[]>("/api/v1/admin/cafe/feedback"),
        api.get<CategoryOut[]>("/api/v1/admin/cafe/categories"),
        api.get<MenuItemOut[]>("/api/v1/admin/cafe/items"),
        api.get<DiscountOut[]>("/api/v1/admin/cafe/discounts"),
        api.get<TableOut[]>("/api/v1/admin/cafe/tables"),
        api.get<CafeSalesSummaryOut>("/api/v1/admin/cafe/reports/summary", { days: reportDays }),
        api.get<CafeSiteConfig>("/api/v1/site/config").catch(() => null),
      ]);
      setSettings(cfg);
      setOpenTimeInput(cfg.opening_time ?? "");
      setCloseTimeInput(cfg.closing_time ?? "");
      setQueueOrders(q);
      setWaiterCalls(calls);
      setFeedbacks(fbs);
      setCategories(cats);
      setItems(menuItems);
      setDiscounts(discs);
      setTables(tbls);
      setSummary(rep);
      setItemCatId((prev) => prev || cats[0]?.id || "");
      if (siteCfg) {
        populateInfoState(siteCfg);
      }
      seenOrderIdsRef.current = new Set(q.map((o) => o.id));
      seenCallIdsRef.current = new Set(calls.map((c) => c.id));
    } catch (err) {
      setErrorMsg(
        formatPersianError(err, "بارگذاری اطلاعات پنل مدیریت انجام نشد؛ اتصال اینترنت را بررسی کنید."),
      );
    }
  }, [reportDays]);

  useEffect(() => {
    if (isAuthorizedStaff) {
      void loadAllAdminData();
    }
  }, [isAuthorizedStaff, loadAllAdminData]);

  // Live poll every 5s + gentle chime when new order or waiter call arrives
  useEffect(() => {
    if (!isAuthorizedStaff) {
      return;
    }
    const id = window.setInterval(async () => {
      try {
        const [q, calls, rep, fbs] = await Promise.all([
          api.get<OrderOut[]>("/api/v1/admin/cafe/orders/queue"),
          api.get<WaiterCallOut[]>("/api/v1/admin/cafe/waiter-calls"),
          api.get<CafeSalesSummaryOut>("/api/v1/admin/cafe/reports/summary", {
            days: reportDays,
          }),
          api.get<OrderFeedbackOut[]>("/api/v1/admin/cafe/feedback"),
        ]);

        const prevOrders = seenOrderIdsRef.current;
        const prevCalls = seenCallIdsRef.current;
        const hasNewOrder = prevOrders !== null && q.some((o) => !prevOrders.has(o.id));
        const hasNewCall = prevCalls !== null && calls.some((c) => !prevCalls.has(c.id));

        seenOrderIdsRef.current = new Set(q.map((o) => o.id));
        seenCallIdsRef.current = new Set(calls.map((c) => c.id));

        setQueueOrders(q);
        setWaiterCalls(calls);
        setSummary(rep);
        setFeedbacks(fbs);

        if (soundEnabled && (hasNewOrder || hasNewCall)) {
          playGentleCafeChime();
        }
      } catch {
        // Silent retry
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [isAuthorizedStaff, soundEnabled, reportDays]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setErrorMsg(null);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await login({ identifier: "admin@cafe.ir", password: password.trim() });
    } catch {
      // Handled via authError
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const toggleOrderLinePrepared = (orderId: string, lineId: string) => {
    const key = `${orderId}:${lineId}`;
    setCheckedOrderLines((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const queueCounts = useMemo(() => {
    let placed = 0;
    let preparing = 0;
    let ready = 0;
    for (const o of queueOrders) {
      if (o.status === "placed") placed += 1;
      else if (o.status === "preparing") preparing += 1;
      else if (o.status === "ready") ready += 1;
    }
    return { all: queueOrders.length, placed, preparing, ready };
  }, [queueOrders]);

  const filteredQueueOrders = useMemo(() => {
    if (queueFilter === "all") return queueOrders;
    return queueOrders.filter((o) => o.status === queueFilter);
  }, [queueOrders, queueFilter]);

  const activeBarSummary = useMemo(() => {
    const tally = new Map<string, number>();
    for (const o of queueOrders) {
      if (o.status !== "placed" && o.status !== "preparing") continue;
      for (const line of o.items) {
        const idx = line.item_name_snapshot.indexOf(" (");
        const base =
          idx > 0 && line.item_name_snapshot.endsWith(")")
            ? line.item_name_snapshot.slice(0, idx)
            : line.item_name_snapshot;
        tally.set(base, (tally.get(base) ?? 0) + line.quantity);
      }
    }
    return Array.from(tally.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [queueOrders]);

  const outOfStockCount = useMemo(() => items.filter((i) => !i.is_available).length, [items]);

  const tableAnalytics = useMemo(() => {
    let occupied = 0;
    let calling = 0;
    const tableOrdersMap = new Map<
      string,
      { activeCount: number; readyCount: number; totalAmount: number; oldestMinutes: number; customerName?: string }
    >();
    const tableCallsMap = new Map<string, WaiterCallOut[]>();

    for (const call of waiterCalls) {
      const list = tableCallsMap.get(call.table_id) ?? [];
      list.push(call);
      tableCallsMap.set(call.table_id, list);
    }

    for (const order of queueOrders) {
      if (order.status !== "placed" && order.status !== "preparing" && order.status !== "ready") continue;
      const prev = tableOrdersMap.get(order.table_id) ?? {
        activeCount: 0,
        readyCount: 0,
        totalAmount: 0,
        oldestMinutes: 0,
        customerName: order.customer_name ?? undefined,
      };
      if (order.status === "ready") {
        prev.readyCount += 1;
      } else {
        prev.activeCount += 1;
      }
      prev.totalAmount += order.total_toman;
      if (!prev.customerName && order.customer_name) {
        prev.customerName = order.customer_name;
      }
      const mins = getElapsedMinutes(order.created_at, nowMs);
      if (mins > prev.oldestMinutes) {
        prev.oldestMinutes = mins;
      }
      tableOrdersMap.set(order.table_id, prev);
    }

    for (const t of tables) {
      const orderInfo = tableOrdersMap.get(t.id);
      const calls = tableCallsMap.get(t.id);
      if (orderInfo && (orderInfo.activeCount > 0 || orderInfo.readyCount > 0)) {
        occupied++;
      }
      if (calls && calls.length > 0) {
        calling++;
      }
    }

    const total = tables.length;
    const free = Math.max(0, total - occupied);
    const occupancyRate = total > 0 ? Math.round((occupied / total) * 100) : 0;

    return {
      total,
      occupied,
      calling,
      free,
      occupancyRate,
      tableOrdersMap,
      tableCallsMap,
    };
  }, [tables, queueOrders, waiterCalls, nowMs]);

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const q = tableSearchQuery.trim().toLowerCase();
      if (q) {
        const nameMatch = t.name.toLowerCase().includes(q) || toPersianDigits(t.name).includes(q);
        const codeMatch = t.code.toLowerCase().includes(q);
        if (!nameMatch && !codeMatch) return false;
      }

      if (tableStatusFilter === "all") return true;
      const orderInfo = tableAnalytics.tableOrdersMap.get(t.id);
      const calls = tableAnalytics.tableCallsMap.get(t.id);
      const isOccupied = Boolean(orderInfo && (orderInfo.activeCount > 0 || orderInfo.readyCount > 0));
      const isCalling = Boolean(calls && calls.length > 0);

      if (tableStatusFilter === "calling") return isCalling;
      if (tableStatusFilter === "active") return isOccupied;
      if (tableStatusFilter === "free") return !isOccupied && !isCalling;
      return true;
    });
  }, [tables, tableSearchQuery, tableStatusFilter, tableAnalytics]);

  const salesMetrics = useMemo(() => {
    if (!summary) return null;
    const gross = summary.gross_revenue_toman || 0;
    const online = summary.online_revenue_toman || 0;
    const payAtTable = summary.pay_at_table_revenue_toman || 0;
    const discount = summary.total_discount_given_toman || 0;
    const paid = summary.paid_orders || 0;
    const total = summary.total_orders || 0;

    const aov = paid > 0 ? Math.round(gross / paid) : 0;
    const successRate = total > 0 ? Math.round((paid / total) * 100) : 100;
    const onlinePct = gross > 0 ? Math.round((online / gross) * 100) : 0;
    const tablePct = gross > 0 ? Math.max(0, 100 - onlinePct) : 0;

    return {
      gross,
      online,
      payAtTable,
      discount,
      paid,
      total,
      aov,
      successRate,
      onlinePct,
      tablePct,
      topItems: summary.top_selling_items || [],
    };
  }, [summary]);

  const feedbackStats = useMemo(() => {
    const total = feedbacks.length;
    let great = 0;
    let okay = 0;
    let poor = 0;
    let pendingFollowUp = 0;

    for (const fb of feedbacks) {
      if (fb.rating === "great") great++;
      else if (fb.rating === "okay") {
        okay++;
        if (!fb.resolved) pendingFollowUp++;
      } else {
        poor++;
        if (!fb.resolved) pendingFollowUp++;
      }
    }

    const greatPct = total > 0 ? Math.round((great / total) * 100) : 0;
    const okayPct = total > 0 ? Math.round((okay / total) * 100) : 0;
    const poorPct = total > 0 ? Math.max(0, 100 - greatPct - okayPct) : 0;

    return { total, great, okay, poor, pendingFollowUp, greatPct, okayPct, poorPct };
  }, [feedbacks]);

  const filteredFeedbacks = useMemo(() => {
    if (feedbackFilter === "all") return feedbacks;
    if (feedbackFilter === "great") return feedbacks.filter((fb) => fb.rating === "great");
    return feedbacks.filter((fb) => (fb.rating === "okay" || fb.rating === "poor") && !fb.resolved);
  }, [feedbacks, feedbackFilter]);

  const handleToggleAcceptingOrders = async () => {
    if (!settings) {
      return;
    }
    try {
      const updated = await api.patch<CafeSettingsOut>("/api/v1/admin/cafe/settings", {
        is_accepting_orders: !settings.is_accepting_orders,
      });
      setSettings(updated);
      showToast(updated.is_accepting_orders ? "سفارش‌گیری فعال شد" : "سفارش‌گیری بسته شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "تغییر وضعیت سفارش‌گیری انجام نشد."));
    }
  };

  const handleAckWaiterCall = async (callId: string) => {
    try {
      await api.patch(`/api/v1/admin/cafe/waiter-calls/${callId}/ack`);
      setWaiterCalls((prev) => prev.filter((c) => c.id !== callId));
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ثبت رسیدگی به درخواست سالن‌دار انجام نشد."));
    }
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setUploadingLogo(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploaded = await api.upload<MediaFileOut>("/api/v1/admin/media", formData);
      setInfoLogoUrl(uploaded.url);
      showToast("لوگوی کافه آپلود شد؛ دکمه ذخیره را بزنید");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "آپلود لوگو انجام نشد؛ فرمت یا حجم تصویر را بررسی کنید."));
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleHeroImageUpload = async (
    side: "right" | "left",
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    const setBusy = side === "right" ? setUploadingHeroRight : setUploadingHeroLeft;
    setBusy(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploaded = await api.upload<MediaFileOut>("/api/v1/admin/media", formData);
      if (side === "right") {
        setInfoHeroRightImage(uploaded.url);
      } else {
        setInfoHeroLeftImage(uploaded.url);
      }
      showToast("تصویر صفحه اصلی آپلود شد؛ دکمه ذخیره را بزنید");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "آپلود تصویر انجام نشد؛ فرمت یا حجم را بررسی کنید."));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFeedbackResolved = async (feedbackId: string) => {
    try {
      const updated = await api.patch<OrderFeedbackOut>(
        `/api/v1/admin/cafe/feedback/${feedbackId}/resolve`,
      );
      setFeedbacks((prev) => prev.map((fb) => (fb.id === updated.id ? updated : fb)));
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ثبت پیگیری نظر انجام نشد."));
    }
  };

  const handleSaveCafeInfo = async (e: FormEvent) => {
    e.preventDefault();
    setSavingInfo(true);
    setErrorMsg(null);
    try {
      const cleanMap = infoMapUrl.trim();
      let resolvedLat = infoLat.trim();
      let resolvedLng = infoLng.trim();
      if (cleanMap) {
        const pinMatch = cleanMap.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
        const atMatch = cleanMap.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
        const pairMatch = cleanMap.match(/(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
        const match = pinMatch ?? atMatch ?? pairMatch;
        if (match?.[1] && match[2]) {
          resolvedLat = match[1];
          resolvedLng = match[2];
        }
      }
      const updated = await api.put<CafeSiteConfig>("/api/v1/admin/site/config", {
        site_name: infoSiteName.trim() || "کافه وایب",
        tagline: null,
        logo_url: infoLogoUrl.trim() || null,
        phone: infoPhone.trim() || null,
        address: infoAddress.trim() || null,
        working_hours: infoHoursText.trim() || null,
        social_links: infoInstagram.trim() ? { instagram: infoInstagram.trim() } : {},
        extra: {
          latitude: resolvedLat,
          longitude: resolvedLng,
          map_url: cleanMap,
          wifi_ssid: infoWifiSsid.trim(),
          wifi_password: infoWifiPass.trim(),
          roast_origin: infoRoastOrigin.trim(),
          hero_right_image: infoHeroRightImage.trim(),
          hero_left_image: infoHeroLeftImage.trim(),
          amenities: infoAmenities,
        },
      });
      populateInfoState(updated);
      showToast("مشخصات، لوگو، تصاویر و لوکیشن کافه ذخیره شد");
    } catch (err) {
      setErrorMsg(
        formatPersianError(err, "ذخیره اطلاعات کافه انجام نشد؛ اتصال یا سطح دسترسی را بررسی کنید."),
      );
    } finally {
      setSavingInfo(false);
    }
  };

  const handleSaveHours = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const updated = await api.patch<CafeSettingsOut>("/api/v1/admin/cafe/settings", {
        opening_time: openTimeInput.trim() || null,
        closing_time: closeTimeInput.trim() || null,
      });
      setSettings(updated);
      setModal(null);
      showToast("ساعت سفارش‌گیری ذخیره شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "فرمت ساعت باید به شکل 08:00 و 23:30 باشد."));
    }
  };

  const handleOrderStatus = async (orderId: string, status: OrderStatus) => {
    try {
      await api.patch(`/api/v1/admin/cafe/orders/${orderId}/status`, { status });
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(formatPersianError(err, "تغییر وضعیت سفارش انجام نشد."));
    }
  };

  const handleMarkPaid = async (orderId: string) => {
    try {
      await api.patch(`/api/v1/admin/cafe/orders/${orderId}/mark-paid`);
      await loadAllAdminData();
      showToast("تسویه سفارش ثبت شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ثبت تسویه سفارش انجام نشد."));
    }
  };

  const handlePrintThermalReceipt = (order: OrderOut) => {
    if (typeof window === "undefined") {
      return;
    }
    const escapeHtml = (val: string) =>
      val
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const brand = escapeHtml((infoSiteName || "کافه وایب").trim());
    const tableLabel = escapeHtml(toPersianDigits(order.table_name_snapshot));
    const orderNum = escapeHtml(toPersianDigits(order.order_number));
    const timeStr = escapeHtml(formatTehranTime(order.created_at));
    const guestLine = [order.customer_name, order.customer_phone]
      .filter(Boolean)
      .map((s) => escapeHtml(toPersianDigits(String(s))))
      .join(" · ");

    const itemsRowsHtml = order.items
      .map((line) => {
        const openIdx = line.item_name_snapshot.indexOf(" (");
        const hasCustom = openIdx > 0 && line.item_name_snapshot.endsWith(")");
        const baseName = escapeHtml(
          toPersianDigits(
            hasCustom ? line.item_name_snapshot.slice(0, openIdx) : line.item_name_snapshot,
          ),
        );
        const notes = hasCustom
          ? escapeHtml(toPersianDigits(line.item_name_snapshot.slice(openIdx + 2, -1)))
          : "";
        const qty = escapeHtml(toPersianDigits(line.quantity));
        const price = escapeHtml(formatToman(line.line_total_toman));
        return `
          <tr>
            <td class="item-col">
              <div class="item-name">${baseName}</div>
              ${notes ? `<div class="item-notes">• ${notes}</div>` : ""}
            </td>
            <td class="qty-col">${qty}</td>
            <td class="price-col">${price}</td>
          </tr>
        `;
      })
      .join("");

    const discountRowHtml =
      order.discount_toman > 0
        ? `<div class="sum-row"><span>تخفیف</span><span>- ${escapeHtml(formatToman(order.discount_toman))}</span></div>`
        : "";

    const paymentStatusText =
      order.payment_status === "paid"
        ? "تسویه شده"
        : order.payment_method === "online"
          ? "در انتظار پرداخت آنلاین"
          : "پرداخت حضوری سر میز";

    const receiptHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>فیش ${orderNum}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; font-feature-settings: "locl" 0; }
    body {
      width: 72mm;
      margin: 0 auto;
      padding: 4mm 2mm 8mm;
      font-family: "Estedad", "Vazirmatn", Tahoma, Arial, sans-serif;
      color: #000;
      background: #fff;
      font-size: 12px;
      line-height: 1.5;
    }
    .header { text-align: center; border-bottom: 1.5px dashed #000; padding-bottom: 6px; }
    .brand { font-size: 18px; font-weight: 900; margin: 0; }
    .table-badge {
      display: inline-block;
      margin-top: 4px;
      padding: 2px 10px;
      border: 1.5px solid #000;
      border-radius: 6px;
      font-size: 14px;
      font-weight: 900;
    }
    .meta { margin-top: 5px; font-size: 11px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; }
    th {
      border-bottom: 1px solid #000;
      padding: 4px 0;
      font-size: 11px;
      font-weight: 900;
      text-align: right;
    }
    td { padding: 5px 0; vertical-align: top; border-bottom: 1px dotted #888; }
    .item-name { font-weight: 800; font-size: 12px; }
    .item-notes { font-size: 10.5px; font-weight: 700; margin-top: 2px; }
    .qty-col { width: 14mm; text-align: center; font-weight: 900; }
    .price-col { width: 24mm; text-align: left; font-weight: 700; font-size: 11px; }
    th.qty-head { text-align: center; }
    th.price-head { text-align: left; }
    .totals { border-top: 1.5px dashed #000; padding-top: 6px; }
    .sum-row { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; margin-bottom: 3px; }
    .grand-total { display: flex; justify-content: space-between; font-size: 14px; font-weight: 900; margin-top: 4px; }
    .pay-box {
      margin-top: 6px;
      text-align: center;
      border: 1px solid #000;
      border-radius: 5px;
      padding: 3px;
      font-size: 11px;
      font-weight: 800;
    }
    .footer { margin-top: 8px; text-align: center; font-size: 10.5px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="header">
    <p class="brand">${brand}</p>
    <div class="table-badge">${tableLabel}</div>
    <div class="meta" dir="ltr">${orderNum} · ${timeStr}</div>
    ${guestLine ? `<div class="meta">${guestLine}</div>` : ""}
  </div>
  <table>
    <thead>
      <tr>
        <th>آیتم</th>
        <th class="qty-head">تعداد</th>
        <th class="price-head">مبلغ</th>
      </tr>
    </thead>
    <tbody>${itemsRowsHtml}</tbody>
  </table>
  <div class="totals">
    ${discountRowHtml}
    <div class="grand-total">
      <span>جمع کل</span>
      <span>${escapeHtml(formatToman(order.total_toman))}</span>
    </div>
    <div class="pay-box">${paymentStatusText}</div>
  </div>
  <div class="footer">نوش جان · سپاس از انتخاب شما</div>
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      return;
    }
    doc.open();
    doc.write(receiptHtml);
    doc.close();

    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => iframe.remove(), 1500);
      }
    }, 250);
  };

  const handleToggleAvailability = async (item: MenuItemOut) => {
    try {
      const updated = await api.patch<MenuItemOut>(
        `/api/v1/admin/cafe/items/${item.id}/availability`,
        { is_available: !item.is_available },
      );
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    } catch (err) {
      setErrorMsg(formatPersianError(err, "تغییر وضعیت موجودی انجام نشد."));
    }
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setUploadingPhoto(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploaded = await api.upload<MediaFileOut>("/api/v1/admin/media", formData);
      setItemImageUrl(uploaded.url);
      showToast("عکس به فرمت WebP آپلود شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "آپلود عکس انجام نشد؛ فرمت یا حجم تصویر را بررسی کنید."));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const openAddItemModal = () => {
    setEditingItemId(null);
    setItemCatId(selectedMenuCatId !== "all" ? selectedMenuCatId : categories[0]?.id || "");
    setItemName("");
    setItemDesc("");
    setItemPrice("");
    setItemBadge("");
    setItemFeatured(false);
    setItemImageUrl("");
    setModal("add_item");
  };

  const openEditItemModal = (item: MenuItemOut) => {
    setEditingItemId(item.id);
    setItemCatId(item.category_id);
    setItemName(item.name);
    setItemDesc(item.description ?? "");
    setItemPrice(String(item.price_toman));
    setItemBadge(item.badge ?? "");
    setItemFeatured(item.is_featured);
    setItemImageUrl(item.image_url ?? "");
    setModal("edit_item");
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!catTitle.trim()) {
      return;
    }
    try {
      const autoSlug = buildAutoCategorySlug(
        catTitle,
        new Set(categories.map((c) => c.slug)),
      );
      const created = await api.post<CategoryOut>("/api/v1/admin/cafe/categories", {
        title: catTitle.trim(),
        slug: autoSlug,
        sort_order: categories.length + 1,
      });
      setCategories((prev) => [...prev, created]);
      setItemCatId((prev) => prev || created.id);
      setCatTitle("");
      setModal(null);
      showToast("دسته‌بندی جدید اضافه شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "افزودن دسته‌بندی انجام نشد."));
    }
  };

  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault();
    const price = Number(itemPrice);
    if (!itemCatId || !itemName.trim() || !Number.isFinite(price) || price <= 0) {
      return;
    }
    try {
      if (modal === "edit_item" && editingItemId) {
        const updated = await api.patch<MenuItemOut>(
          `/api/v1/admin/cafe/items/${editingItemId}`,
          {
            category_id: itemCatId,
            name: itemName.trim(),
            description: itemDesc.trim() || null,
            price_toman: price,
            image_url: itemImageUrl || null,
            badge: itemBadge.trim() || null,
            is_featured: itemFeatured,
          },
        );
        setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
        showToast("تغییرات آیتم ذخیره شد");
      } else {
        const created = await api.post<MenuItemOut>("/api/v1/admin/cafe/items", {
          category_id: itemCatId,
          name: itemName.trim(),
          description: itemDesc.trim() || null,
          price_toman: price,
          image_url: itemImageUrl || null,
          badge: itemBadge.trim() || null,
          is_featured: itemFeatured,
          sort_order: items.length + 1,
        });
        setItems((prev) => [...prev, created]);
        showToast("آیتم جدید اضافه شد");
      }
      setEditingItemId(null);
      setItemName("");
      setItemDesc("");
      setItemPrice("");
      setItemBadge("");
      setItemFeatured(false);
      setItemImageUrl("");
      setModal(null);
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ذخیره آیتم منو انجام نشد."));
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      await api.delete(`/api/v1/admin/cafe/items/${itemId}`);
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      showToast("آیتم حذف شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "حذف آیتم انجام نشد."));
    }
  };

  const handleCreateDiscount = async (e: FormEvent) => {
    e.preventDefault();
    if (!discCode.trim()) {
      return;
    }
    try {
      const maxUsesNum = discMaxUses.trim() ? Number(discMaxUses) : undefined;
      const created = await api.post<DiscountOut>("/api/v1/admin/cafe/discounts", {
        code: discCode.trim().toUpperCase(),
        discount_type: discType,
        value: Number(discValue),
        min_order_toman: Number(discMinOrder) || 0,
        max_uses: maxUsesNum && maxUsesNum > 0 ? maxUsesNum : undefined,
      });
      setDiscounts((prev) => [created, ...prev]);
      setDiscCode("");
      setDiscMinOrder("0");
      setDiscMaxUses("");
      showToast("کد تخفیف ساخته شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ساخت کد تخفیف انجام نشد."));
    }
  };

  const handleChangeReportDays = async (nextDays: 1 | 7 | 30) => {
    setReportDays(nextDays);
    try {
      const rep = await api.get<CafeSalesSummaryOut>("/api/v1/admin/cafe/reports/summary", {
        days: nextDays,
      });
      setSummary(rep);
    } catch (err) {
      setErrorMsg(formatPersianError(err, "دریافت گزارش فروش انجام نشد."));
    }
  };

  const handleCreateTable = async (e: FormEvent) => {
    e.preventDefault();
    if (!tableName.trim()) {
      return;
    }
    try {
      const created = await api.post<TableOut>("/api/v1/admin/cafe/tables", {
        name: toPersianDigits(tableName.trim()),
      });
      setTables((prev) => [...prev, created]);
      setTableName("");
      setModal(null);
      showToast("میز جدید با QR اختصاصی ساخته شد");
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ساخت میز جدید انجام نشد."));
    }
  };

  const handleBulkCreateTables = async (startNum: number, endNum: number) => {
    setCreatingBulk(true);
    setErrorMsg(null);
    try {
      const createdList = await api.post<TableOut[]>("/api/v1/admin/cafe/tables/bulk", {
        start_number: startNum,
        end_number: endNum,
      });
      if (createdList.length > 0) {
        setTables((prev) => [...prev, ...createdList]);
        showToast(`${toPersianDigits(createdList.length)} میز جدید به صورت یکجا ساخته شد`);
      } else {
        showToast("تمام میزهای این بازه قبلاً ساخته شده‌اند");
      }
      setModal(null);
    } catch (err) {
      setErrorMsg(formatPersianError(err, "ساخت گروهی میزها انجام نشد."));
    } finally {
      setCreatingBulk(false);
    }
  };

  const handleDeleteTable = async (table: TableOut) => {
    setErrorMsg(null);
    try {
      await api.delete(`/api/v1/admin/cafe/tables/${table.id}`);
      setTables((prev) => prev.filter((t) => t.id !== table.id));
      if (previewQrTable?.id === table.id) {
        setPreviewQrTable(null);
      }
      showToast(`${toPersianDigits(table.name)} حذف شد`);
    } catch (err) {
      setErrorMsg(formatPersianError(err, "حذف میز انجام نشد."));
    }
  };

  const handleRotateTableQr = async (table: TableOut) => {
    setErrorMsg(null);
    setRotatingTableId(table.id);
    try {
      const updated = await api.post<TableOut>(`/api/v1/admin/cafe/tables/${table.id}/rotate-qr`);
      setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      if (previewQrTable?.id === table.id) {
        setPreviewQrTable(updated);
      }
      showToast(`بارکد QR میز ${toPersianDigits(updated.name)} نوسازی شد`);
    } catch (err) {
      setErrorMsg(formatPersianError(err, "نوسازی بارکد میز با خطا مواجه شد."));
    } finally {
      setRotatingTableId(null);
    }
  };

  const handleCopyTableLink = async (table: TableOut) => {
    try {
      const url = `${window.location.origin}/t/${table.qr_token}`;
      await navigator.clipboard.writeText(url);
      setCopiedTableId(table.id);
      showToast(`لینک منوی ${toPersianDigits(table.name)} در کلیپ‌بورد کپی شد`);
      setTimeout(() => setCopiedTableId((prev) => (prev === table.id ? null : prev)), 2200);
    } catch {
      showToast("کپی لینک با خطا مواجه شد");
    }
  };

  const handleDownloadPrintStand = async (table: TableOut) => {
    try {
      const res = await fetch(`/api/proxy/api/v1/admin/cafe/tables/${table.id}/qr.svg`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error("خطا در دریافت فایل QR");
      }
      const svgText = await res.text();
      const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;

      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("QR render error"));
        image.src = svgDataUrl;
      });

      const W = 1200;
      const H = 1680;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Canvas context unavailable");
      }

      ctx.fillStyle = "#FAF7F2";
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = "#2C1B12";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.roundRect(44, 44, W - 88, H - 88, 44);
      ctx.stroke();

      ctx.strokeStyle = "#C25E33";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(66, 66, W - 132, H - 132, 34);
      ctx.stroke();

      ctx.fillStyle = "#2C1B12";
      ctx.beginPath();
      ctx.roundRect(W / 2 - 64, 130, 128, 128, 32);
      ctx.fill();

      const customLogoResolved = resolveMediaUrl(infoLogoUrl);
      let drewCustomLogo = false;
      if (customLogoResolved) {
        try {
          const logoImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("Logo load error"));
            img.src = customLogoResolved;
          });
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(W / 2 - 64, 130, 128, 128, 32);
          ctx.clip();
          ctx.drawImage(logoImg, W / 2 - 64, 130, 128, 128);
          ctx.restore();
          drewCustomLogo = true;
        } catch {
          drewCustomLogo = false;
        }
      }

      if (!drewCustomLogo) {
        ctx.strokeStyle = "#FAF7F2";
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(W / 2 - 28, 182);
        ctx.lineTo(W / 2 + 22, 182);
        ctx.lineTo(W / 2 + 18, 212);
        ctx.quadraticCurveTo(W / 2 - 3, 228, W / 2 - 24, 212);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(W / 2 + 24, 196, 10, -Math.PI / 2, Math.PI / 2);
        ctx.stroke();
        ctx.strokeStyle = "#C25E33";
        ctx.beginPath();
        ctx.moveTo(W / 2 - 8, 168);
        ctx.lineTo(W / 2 - 4, 156);
        ctx.moveTo(W / 2 + 8, 168);
        ctx.lineTo(W / 2 + 12, 156);
        ctx.stroke();
      }

      const brandName = (infoSiteName || "کافه وایب").trim();
      const subText = (infoTagline || "قهوه تخصصی · منوی دیجیتال سر میز").trim();
      ctx.textAlign = "center";
      ctx.direction = "rtl";
      ctx.fillStyle = "#23160F";
      ctx.font = '900 68px "Estedad", "Vazirmatn", sans-serif';
      ctx.fillText(brandName, W / 2, 355);

      ctx.fillStyle = "#7A6455";
      ctx.font = '700 30px "Estedad", "Vazirmatn", sans-serif';
      ctx.fillText(subText, W / 2, 412);

      const qrBoxSize = 760;
      const qrBoxX = (W - qrBoxSize) / 2;
      const qrBoxY = 475;
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.roundRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 42);
      ctx.fill();
      ctx.strokeStyle = "#E2D6C3";
      ctx.lineWidth = 4;
      ctx.stroke();

      const qrPad = 56;
      ctx.drawImage(
        qrImg,
        qrBoxX + qrPad,
        qrBoxY + qrPad,
        qrBoxSize - qrPad * 2,
        qrBoxSize - qrPad * 2,
      );

      const bannerW = 860;
      const bannerH = 118;
      const bannerX = (W - bannerW) / 2;
      const bannerY = 1310;
      ctx.fillStyle = "#2C1B12";
      ctx.beginPath();
      ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 28);
      ctx.fill();

      const cleanTableLabel = toPersianDigits(table.name);
      ctx.fillStyle = "#FAF7F2";
      ctx.font = '900 40px "Estedad", "Vazirmatn", sans-serif';
      ctx.fillText(`اسکن کنید و سفارش دهید • ${cleanTableLabel}`, W / 2, bannerY + 73);

      ctx.fillStyle = "#7A6455";
      ctx.font = '700 26px "Estedad", "Vazirmatn", sans-serif';
      ctx.fillText("مشاهده منو، شخصی‌سازی نوشیدنی و پرداخت آسان بدون نصب برنامه", W / 2, 1510);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (!blob) {
        throw new Error("PNG export failed");
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stand-${table.code.toLowerCase()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`استند آماده چاپ ${cleanTableLabel} دانلود شد`);
    } catch {
      setErrorMsg("ساخت فایل استند چاپ با خطا مواجه شد");
    }
  };

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cafe-bg text-sm font-extrabold text-cafe-muted transition-colors duration-300">
        در حال بارگذاری پنل مدیریت کافه...
      </div>
    );
  }

  if (!isAuthorizedStaff) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cafe-bg px-4 text-cafe-fg transition-colors duration-300">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative w-full max-w-md rounded-3xl border border-cafe-border bg-cafe-card p-8 shadow-[0_14px_40px_rgba(28,20,17,0.06)] dark:shadow-[0_18px_44px_rgba(0,0,0,0.45)]"
        >
          <div className="absolute top-5 left-5">
            <CafeThemeToggle className="bg-cafe-well" />
          </div>

          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1C1411] text-[#FAF7F2] shadow-md dark:bg-[#2A201B] dark:text-[#F5EFE6] dark:ring-1 dark:ring-[rgba(255,240,225,0.1)]">
            <LayoutDashboard className="h-7 w-7" />
          </div>
          <h1 className="mt-5 text-center text-2xl font-black text-cafe-fg">
            پنل مدیریت · کافه وایب
          </h1>
          <p className="mt-1.5 text-center text-xs font-semibold text-cafe-muted">
            سفارش‌ها، منو، میزها، فروش و اطلاعات کافه
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-extrabold text-cafe-muted">
                رمز ورود پنل مدیریت
              </label>
              <input
                dir="ltr"
                type="password"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full rounded-2xl border border-cafe-border bg-cafe-well px-4 py-3 text-center text-base font-black tracking-widest text-cafe-fg outline-none focus:border-cafe-accent focus:bg-cafe-card"
              />
            </div>

            {(authError || (user && !isAuthorizedStaff)) && (
              <div className="rounded-2xl bg-rose-50 px-4 py-3 text-xs font-extrabold text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                {user && !isAuthorizedStaff
                  ? "این حساب دسترسی مدیریت ندارد."
                  : formatPersianError(
                      new Error(authError ?? ""),
                      "رمز ورود اشتباه است یا ارتباط با سرور برقرار نشد.",
                    )}
              </div>
            )}

            <motion.button
              type="submit"
              whileTap={{ scale: 0.98 }}
              disabled={authLoading}
              className="w-full cursor-pointer rounded-2xl bg-cafe-cta py-3.5 text-base font-black text-cafe-cta-fg shadow-md transition hover:opacity-92 disabled:opacity-50"
            >
              {authLoading ? "در حال ورود..." : "ورود به پنل مدیریت"}
            </motion.button>
          </form>

          <div className="mt-6 text-center">
            <Link href="/" className="text-xs font-extrabold text-cafe-muted hover:text-cafe-fg">
              بازگشت به منوی کافه وایب
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  const tabs: { id: AdminTab; label: string }[] = [
    { id: "queue", label: `سفارش‌ها (${toPersianDigits(queueOrders.length)})` },
    { id: "menu", label: "منو و موجودی" },
    { id: "tables", label: "میزها و فروش" },
    { id: "info", label: "اطلاعات کافه و نظرات" },
  ];

  const filteredMenuItems = items.filter((item) => {
    if (onlyOutOfStock && item.is_available) {
      return false;
    }
    if (selectedMenuCatId !== "all" && item.category_id !== selectedMenuCatId) {
      return false;
    }
    const q = menuSearchQuery.trim().toLowerCase();
    if (!q) {
      return true;
    }
    return (
      item.name.toLowerCase().includes(q) ||
      (item.description ?? "").toLowerCase().includes(q)
    );
  });

  const feedbackAvgScore =
    feedbacks.length > 0
      ? (
          feedbacks.reduce(
            (sum, fb) => sum + (fb.rating === "great" ? 5 : fb.rating === "okay" ? 3 : 1),
            0,
          ) / feedbacks.length
        ).toFixed(1)
      : null;

  const adminLogoSrc = resolveMediaUrl(infoLogoUrl);

  return (
    <div className="min-h-screen bg-[#FAF9F6] pb-24 text-cafe-fg transition-colors duration-300 sm:pb-20 dark:bg-[#14110F]">
      {/* Creative Unified Header (Matching Menu Style) */}
      <header className="sticky top-0 z-20 border-b border-cafe-border/80 bg-white/88 backdrop-blur-xl transition-colors duration-300 dark:bg-[#1A1512]/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3.5 sm:px-6 sm:py-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#4E633A] text-[#FAF7F2] sm:h-11 sm:w-11 dark:bg-[#6A843F] dark:text-[#120E0C]">
              {adminLogoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={adminLogoSrc} alt={infoSiteName} className="h-full w-full object-cover" />
              ) : (
                <Coffee className="h-5 w-5" />
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2.5">
              <h1 className="whitespace-nowrap text-base font-black tracking-tight text-cafe-fg sm:text-xl lg:text-2xl">
                {infoSiteName || "کافه وایب"}
              </h1>
              <span className="hidden items-center gap-1.5 rounded-lg bg-[#4E633A]/12 px-2.5 py-1 text-[11px] font-black text-[#4E633A] sm:inline-flex dark:bg-[#6A843F]/20 dark:text-[#A3C277]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-sm bg-[#4E633A] dark:bg-[#A3C277]" />
                <span>میز بار</span>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/menu"
              className="inline-flex h-9 items-center rounded-xl border border-cafe-border bg-white px-2.5 text-[11px] font-extrabold text-cafe-fg transition hover:border-[#4E633A] sm:px-3.5 sm:text-xs dark:bg-[#221C18]"
            >
              منوی مشتری
            </Link>

            <CafeThemeToggle className="bg-white dark:bg-[#221C18]" />

            <button
              type="button"
              onClick={() => void logout()}
              aria-label="خروج"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-white text-cafe-muted transition hover:border-rose-400 hover:text-rose-600 dark:bg-[#221C18]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Desktop & Tablet 4-Tab Bar (Unified Sage Green Active Pill) */}
        <div className="no-scrollbar mx-auto hidden max-w-5xl gap-1.5 overflow-x-auto px-4 pb-3 sm:flex sm:px-6 lg:px-8">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs font-black transition sm:text-sm ${
                  active ? "text-[#FAF7F2] dark:text-[#120E0C]" : "text-cafe-muted hover:text-cafe-fg"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="activeAdminTab"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-xl bg-[#4E633A] dark:bg-[#6A843F]"
                  />
                )}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 lg:px-8">
        {/* Blinking Live Waiter Calls Alert Banner */}
        <AnimatePresence>
          {waiterCalls.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mb-5 space-y-2"
            >
              {waiterCalls.map((call) => (
                <div
                  key={call.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-cafe-accent bg-cafe-accent/12 px-4 py-3 shadow-sm"
                >
                  <div className="flex items-center gap-2.5 text-xs font-black text-cafe-fg sm:text-sm">
                    <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-cafe-accent text-[#FAF7F2] dark:text-[#120E0C]">
                      <span className="absolute inset-0 animate-ping rounded-xl bg-cafe-accent opacity-40" />
                      <Bell className="relative h-4 w-4 animate-bounce" />
                    </span>
                    <span>
                      {toPersianDigits(call.table_name_snapshot)} سالن‌دار را صدا زد (
                      <span className="text-cafe-accent">{WAITER_REASON_LABEL[call.reason]}</span>)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAckWaiterCall(call.id)}
                    className="cursor-pointer rounded-xl bg-cafe-cta px-4 py-2 text-xs font-black text-cafe-cta-fg transition hover:opacity-90"
                  >
                    انجام شد
                  </button>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {notice && (
          <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-black text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-200">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-black text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* TAB 1: BARISTA KDS RECEIPT QUEUE (Decluttered, Animated & Zero-Emoji) */}
        {activeTab === "queue" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            {/* 1. Unified Sliding Status Filter Bar & On-Bar Pulse */}
            <div className="flex flex-col gap-3 rounded-3xl border border-cafe-border/80 bg-white/85 p-3.5 shadow-[0_8px_26px_rgba(28,20,17,0.03)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between dark:border-[#2C241E] dark:bg-[#1C1714]/90">
              <div className="no-scrollbar relative inline-flex items-center gap-1 overflow-x-auto rounded-2xl border border-cafe-border/70 bg-cafe-well p-1">
                {(
                  [
                    { key: "all", label: "همه", count: queueCounts.all },
                    { key: "placed", label: "جدید", count: queueCounts.placed },
                    { key: "preparing", label: "در حال تهیه", count: queueCounts.preparing },
                    { key: "ready", label: "آماده سرو", count: queueCounts.ready },
                  ] as const
                ).map((f) => {
                  const isActive = queueFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setQueueFilter(f.key)}
                      className={`relative z-10 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-colors ${
                        isActive ? "text-[#FAF7F2] dark:text-[#120E0C]" : "text-cafe-muted hover:text-cafe-fg"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="queueFilterPill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 -z-10 rounded-xl bg-[#4E633A] shadow-xs dark:bg-[#6A843F]"
                        />
                      )}
                      <span>{f.label}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${
                          isActive
                            ? "bg-[#FAF7F2]/20 text-[#FAF7F2] dark:bg-[#120E0C]/20 dark:text-[#120E0C]"
                            : "bg-cafe-card text-cafe-fg"
                        }`}
                      >
                        {toPersianDigits(f.count)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeBarSummary.length > 0 && (
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto text-xs">
                  <span className="inline-flex shrink-0 items-center gap-1 font-black text-[#4E633A] dark:text-[#A3C277]">
                    <motion.span
                      animate={{ scale: [1, 1.18, 1] }}
                      transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                      className="inline-flex"
                    >
                      <Flame className="h-3.5 w-3.5" />
                    </motion.span>
                    <span>روی بار:</span>
                  </span>
                  {activeBarSummary.map(([name, qty]) => (
                    <span
                      key={name}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#4E633A]/20 bg-[#4E633A]/[0.07] px-2.5 py-1 text-[11px] font-black text-cafe-fg dark:border-[#6A843F]/30 dark:bg-[#6A843F]/15"
                    >
                      <span className="tabular-nums text-[#4E633A] dark:text-[#A3C277]">
                        {toPersianDigits(qty)}×
                      </span>
                      <span>{toPersianDigits(name)}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {filteredQueueOrders.length === 0 ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                className="rounded-3xl border border-cafe-border/80 bg-white/85 p-14 text-center backdrop-blur-md dark:border-[#2C241E] dark:bg-[#1C1714]/90"
              >
                <motion.div
                  animate={{ y: [0, -5, 0] }}
                  transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                  className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4E633A]/12 text-[#4E633A] dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                >
                  <Coffee className="h-6 w-6" />
                </motion.div>
                <p className="mt-3.5 text-sm font-black text-cafe-fg">
                  {queueOrders.length === 0
                    ? "صف سفارش‌ها خالی است"
                    : "فیشی در این وضعیت وجود ندارد"}
                </p>
                <p className="mt-1 text-xs font-semibold text-cafe-muted">
                  سفارش‌های جدید مشتریان به‌صورت زنده اینجا ظاهر می‌شوند
                </p>
              </motion.div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                <AnimatePresence mode="popLayout">
                  {filteredQueueOrders.map((order, idx) => {
                    const statusMeta = STATUS_BADGE[order.status];
                    const stepAction =
                      order.status !== "delivered" && order.status !== "cancelled"
                        ? NEXT_STATUS_ACTION[order.status]
                        : null;
                    const elapsedMin = getElapsedMinutes(order.created_at, nowMs);
                    const slaCls =
                      elapsedMin >= 12
                        ? "bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200"
                        : elapsedMin >= 8
                          ? "bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
                          : "bg-cafe-well text-cafe-muted";
                    const topStripCls =
                      order.status === "ready"
                        ? "bg-[#4E633A] dark:bg-[#8FB063]"
                        : order.status === "preparing"
                          ? "bg-cafe-accent"
                          : "bg-amber-500";

                    return (
                      <motion.div
                        key={order.id}
                        layout
                        initial={{ opacity: 0, y: 14, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.94 }}
                        transition={{
                          duration: 0.26,
                          delay: Math.min(idx * 0.04, 0.24),
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        whileHover={{ y: -3 }}
                        className="relative flex flex-col justify-between overflow-hidden rounded-3xl border border-cafe-border/85 bg-white/95 p-5 shadow-[0_8px_24px_rgba(28,20,17,0.04)] backdrop-blur-md transition-colors dark:border-[#2C241E] dark:bg-[#1C1714]/95 dark:shadow-[0_14px_30px_rgba(0,0,0,0.38)]"
                      >
                        {/* Animated Top Status Strip */}
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className={`absolute inset-x-0 top-0 h-1 origin-right ${topStripCls}`}
                        />

                        <div>
                          <div className="flex items-center justify-between gap-2 border-b border-dashed border-cafe-border pb-3">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="shrink-0 rounded-xl bg-[#4E633A] px-2.5 py-1 text-xs font-black text-[#FAF7F2] dark:bg-[#6A843F] dark:text-[#120E0C]">
                                {toPersianDigits(order.table_name_snapshot)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-black text-cafe-fg">
                                  {order.customer_name || "مهمان کافه"}
                                </p>
                                <p className="text-[11px] font-bold tabular-nums text-cafe-muted">
                                  ساعت {formatTehranTime(order.created_at)}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <span
                                className={`rounded-lg px-2 py-0.5 text-[10px] font-black ${statusMeta.cls}`}
                              >
                                {statusMeta.text}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-black tabular-nums ${slaCls}`}
                              >
                                <Timer className="h-3 w-3" />
                                <span>
                                  {elapsedMin === 0
                                    ? "الان"
                                    : `${toPersianDigits(elapsedMin)} دق`}
                                </span>
                              </span>
                            </div>
                          </div>

                          {/* Dynamic Live Ticket Status Line */}
                          {(() => {
                            const cleanName = (raw: string) => {
                              const i = raw.indexOf(" (");
                              return i > 0 && raw.endsWith(")") ? raw.slice(0, i) : raw;
                            };
                            const total = order.items.length;
                            const pendingLines = order.items.filter(
                              (l) => !checkedOrderLines[`${order.id}:${l.id}`],
                            );
                            const done = total - pendingLines.length;
                            const firstName = order.items[0]
                              ? toPersianDigits(cleanName(order.items[0].item_name_snapshot))
                              : "سفارش";
                            const nextName = pendingLines[0]
                              ? toPersianDigits(cleanName(pendingLines[0].item_name_snapshot))
                              : "";
                            const tableName = toPersianDigits(order.table_name_snapshot);

                            let liveText = "";
                            let liveTone = "text-cafe-muted";
                            if (order.status === "placed") {
                              if (elapsedMin >= 8) {
                                liveText = `${tableName} ${toPersianDigits(elapsedMin)} دقیقه است منتظر شروع است`;
                                liveTone = "text-rose-700 dark:text-rose-300";
                              } else if (elapsedMin === 0) {
                                liveText = "سفارش تازه رسید · منتظر شروع باریستا";
                                liveTone = "text-amber-700 dark:text-amber-300";
                              } else {
                                liveText = `${toPersianDigits(elapsedMin)} دقیقه منتظر شروع · اول ${firstName}`;
                                liveTone = "text-amber-700 dark:text-amber-300";
                              }
                            } else if (order.status === "preparing") {
                              if (done === 0) {
                                liveText = `در حال آماده‌سازی ${firstName}...`;
                              } else if (done < total) {
                                liveText = `${toPersianDigits(done)} از ${toPersianDigits(total)} آماده · بعدی: ${nextName}`;
                              } else {
                                liveText = "همه اقلام آماده‌اند · «آماده سرو» را بزنید";
                              }
                              liveTone = "text-[#4E633A] dark:text-[#A3C277]";
                            } else if (order.status === "ready") {
                              liveText = `آماده تحویل · منتظر سرو به ${tableName}`;
                              liveTone = "text-[#4E633A] dark:text-[#A3C277]";
                            }

                            if (!liveText) return null;
                            return (
                              <div className="mt-3 flex items-center gap-2 overflow-hidden rounded-xl bg-cafe-well/70 px-3 py-2">
                                <motion.span
                                  animate={{ opacity: [1, 0.3, 1], scale: [1, 0.85, 1] }}
                                  transition={{ duration: 1.5, repeat: Infinity }}
                                  className={`h-1.5 w-1.5 shrink-0 rounded-xs ${
                                    order.status === "placed"
                                      ? elapsedMin >= 8
                                        ? "bg-rose-500"
                                        : "bg-amber-500"
                                      : "bg-[#4E633A] dark:bg-[#8FB063]"
                                  }`}
                                />
                                <AnimatePresence mode="wait" initial={false}>
                                  <motion.p
                                    key={liveText}
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -6 }}
                                    transition={{ duration: 0.2 }}
                                    className={`truncate text-[11px] font-black ${liveTone}`}
                                  >
                                    {liveText}
                                  </motion.p>
                                </AnimatePresence>
                              </div>
                            );
                          })()}

                          <ul className="my-3.5 divide-y divide-cafe-border/65">
                            {order.items.map((line) => {
                              const openIdx = line.item_name_snapshot.indexOf(" (");
                              const baseName =
                                openIdx > 0 && line.item_name_snapshot.endsWith(")")
                                  ? line.item_name_snapshot.slice(0, openIdx)
                                  : line.item_name_snapshot;
                              const matchedMenuItem = line.menu_item_id
                                ? items.find((it) => it.id === line.menu_item_id)
                                : undefined;
                              const imgSrc = resolveMediaUrl(matchedMenuItem?.image_url);
                              const isChecked = Boolean(checkedOrderLines[`${order.id}:${line.id}`]);

                              return (
                                <li key={line.id} className="py-1.5 first:pt-0 last:pb-0">
                                  <motion.button
                                    whileTap={{ scale: 0.985 }}
                                    type="button"
                                    onClick={() => toggleOrderLinePrepared(order.id, line.id)}
                                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-right transition ${
                                      isChecked
                                        ? "bg-[#4E633A]/[0.08] opacity-70 dark:bg-[#6A843F]/15"
                                        : "hover:bg-cafe-well/70"
                                    }`}
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <span
                                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                                          isChecked
                                            ? "border-[#4E633A] bg-[#4E633A] text-[#FAF7F2] dark:border-[#6A843F] dark:bg-[#6A843F] dark:text-[#120E0C]"
                                            : "border-cafe-border bg-cafe-well text-transparent"
                                        }`}
                                      >
                                        <Check className="h-3 w-3 stroke-[3]" />
                                      </span>
                                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-cafe-well">
                                        {imgSrc ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={imgSrc}
                                            alt={baseName}
                                            className="h-full w-full object-cover"
                                            loading="lazy"
                                          />
                                        ) : (
                                          <div className="flex h-full w-full items-center justify-center text-cafe-muted">
                                            <Coffee className="h-4 w-4" />
                                          </div>
                                        )}
                                      </div>
                                      <p
                                        className={`truncate text-sm font-black transition ${
                                          isChecked
                                            ? "text-cafe-muted line-through"
                                            : "text-cafe-fg"
                                        }`}
                                      >
                                        {toPersianDigits(baseName)}
                                      </p>
                                    </div>

                                    <span className="shrink-0 rounded-lg bg-[#4E633A]/12 px-2.5 py-1 text-xs font-black tabular-nums text-[#4E633A] dark:bg-[#6A843F]/20 dark:text-[#A3C277]">
                                      {toPersianDigits(line.quantity)}×
                                    </span>
                                  </motion.button>
                                </li>
                              );
                            })}
                          </ul>

                          {/* Dynamic Barista Item Prep Progress Bar */}
                          {order.items.length > 0 && (() => {
                            const doneCount = order.items.filter(
                              (l) => checkedOrderLines[`${order.id}:${l.id}`],
                            ).length;
                            const pct = Math.round((doneCount / order.items.length) * 100);
                            return (
                              <div className="mb-3 space-y-1">
                                <div className="flex items-center justify-between text-[10px] font-extrabold text-cafe-muted">
                                  <span>آماده‌سازی اقلام</span>
                                  <span className="tabular-nums text-[#4E633A] dark:text-[#A3C277]">
                                    {toPersianDigits(doneCount)} از {toPersianDigits(order.items.length)}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-md bg-cafe-well">
                                  <motion.div
                                    animate={{ width: `${pct}%` }}
                                    transition={{ type: "spring", stiffness: 260, damping: 28 }}
                                    className="h-full rounded-md bg-[#4E633A] dark:bg-[#8FB063]"
                                  />
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="space-y-3 border-t border-dashed border-cafe-border pt-3">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-sm font-black tabular-nums text-cafe-fg">
                              {formatToman(order.total_toman)}
                            </span>

                            {order.payment_status === "paid" ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-[#4E633A]/15 px-2.5 py-1 font-black text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]">
                                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                                تسویه شده
                              </span>
                            ) : (
                              <motion.button
                                whileTap={{ scale: 0.96 }}
                                type="button"
                                onClick={() => void handleMarkPaid(order.id)}
                                className="cursor-pointer rounded-lg bg-amber-100 px-2.5 py-1 font-black text-amber-950 transition hover:opacity-90 dark:bg-amber-950/60 dark:text-amber-200"
                              >
                                ثبت تسویه حضوری
                              </motion.button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {stepAction && (
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.97 }}
                                onClick={() => void handleOrderStatus(order.id, stepAction.next)}
                                className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-black text-[#FAF7F2] transition hover:opacity-92 ${
                                  order.status === "ready" || order.status === "preparing"
                                    ? "bg-[#4E633A] dark:bg-[#6A843F] dark:text-[#120E0C]"
                                    : "bg-cafe-cta text-cafe-cta-fg"
                                }`}
                              >
                                {order.status === "preparing" && (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                                <span>{stepAction.label}</span>
                              </motion.button>
                            )}
                            <motion.button
                              whileTap={{ scale: 0.92 }}
                              type="button"
                              onClick={() => handlePrintThermalReceipt(order)}
                              title="چاپ فیش حرارتی"
                              aria-label="چاپ فیش حرارتی"
                              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-cafe-well text-[#4E633A] transition hover:border-[#4E633A] dark:text-[#A3C277]"
                            >
                              <Printer className="h-4 w-4" />
                            </motion.button>
                            <motion.button
                              whileTap={{ scale: 0.92 }}
                              type="button"
                              onClick={() => void handleOrderStatus(order.id, "cancelled")}
                              title="لغو سفارش"
                              aria-label="لغو سفارش"
                              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              <X className="h-4 w-4" />
                            </motion.button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        )}

        {/* TAB 2: MENU & STOCK (Creative Sage & Clean Stock Cards) */}
        {activeTab === "menu" && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black text-cafe-fg lg:text-lg">منو و موجودی</h2>
                <button
                  type="button"
                  onClick={() => setOnlyOutOfStock((v) => !v)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-black transition ${
                    onlyOutOfStock
                      ? "bg-rose-600 text-white"
                      : outOfStockCount > 0
                        ? "border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200"
                        : "bg-[#4E633A]/12 text-[#4E633A] dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                  }`}
                >
                  <span>
                    {outOfStockCount > 0
                      ? `${toPersianDigits(outOfStockCount)} ناموجود`
                      : "همه موجود"}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={openAddItemModal}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#4E633A] px-3.5 py-2 text-xs font-black text-[#FAF7F2] transition hover:opacity-92 dark:bg-[#6A843F] dark:text-[#120E0C]"
                >
                  <Plus className="h-4 w-4" />
                  <span>آیتم جدید</span>
                </motion.button>
                <button
                  type="button"
                  onClick={() => setModal("add_category")}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cafe-border bg-white px-3 py-2 text-xs font-extrabold text-cafe-fg transition hover:border-[#4E633A] dark:bg-[#1C1714]"
                >
                  <FolderPlus className="h-4 w-4 text-[#4E633A] dark:text-[#A3C277]" />
                  <span>دسته‌بندی</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModal("discounts")}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cafe-border bg-white px-3 py-2 text-xs font-extrabold text-cafe-fg transition hover:border-[#4E633A] dark:bg-[#1C1714]"
                >
                  <Tag className="h-4 w-4 text-[#4E633A] dark:text-[#A3C277]" />
                  <span>تخفیف ({toPersianDigits(discounts.length)})</span>
                </button>
              </div>
            </div>

            {/* Category Filter Tabs + Quick Search */}
            <div className="flex flex-col gap-3 rounded-2xl border border-cafe-border/80 bg-white/90 p-3 sm:flex-row sm:items-center sm:justify-between dark:bg-[#1C1714]/90">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSelectedMenuCatId("all")}
                  className={`shrink-0 cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-black transition ${
                    selectedMenuCatId === "all"
                      ? "bg-[#4E633A] text-[#FAF7F2] dark:bg-[#6A843F] dark:text-[#120E0C]"
                      : "bg-cafe-well text-cafe-muted hover:text-cafe-fg"
                  }`}
                >
                  همه ({toPersianDigits(items.length)})
                </button>
                {categories.map((cat) => {
                  const count = items.filter((it) => it.category_id === cat.id).length;
                  const active = selectedMenuCatId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedMenuCatId(cat.id)}
                      className={`shrink-0 cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-black transition ${
                        active
                          ? "bg-[#4E633A] text-[#FAF7F2] dark:bg-[#6A843F] dark:text-[#120E0C]"
                          : "bg-cafe-well text-cafe-muted hover:text-cafe-fg"
                      }`}
                    >
                      {cat.title} ({toPersianDigits(count)})
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-2.5 right-3 h-3.5 w-3.5 text-cafe-muted" />
                <input
                  type="text"
                  value={menuSearchQuery}
                  onChange={(e) => setMenuSearchQuery(e.target.value)}
                  placeholder="جستجوی نام آیتم..."
                  className="w-full rounded-xl border border-cafe-border bg-cafe-well py-2 pr-8 pl-3 text-xs font-bold text-cafe-fg outline-none focus:border-[#4E633A] focus:bg-white dark:focus:bg-[#221C18]"
                />
              </div>
            </div>

            {filteredMenuItems.length === 0 ? (
              <div className="rounded-3xl border border-cafe-border bg-white/90 p-12 text-center text-xs font-extrabold text-cafe-muted dark:bg-[#1C1714]/90">
                آیتمی در این دسته‌بندی یا جستجو پیدا نشد.
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                <AnimatePresence mode="popLayout">
                  {filteredMenuItems.map((item) => {
                    const img = resolveMediaUrl(item.image_url);
                    return (
                      <motion.div
                        key={item.id}
                        layout
                        initial={{ opacity: 0, scale: 0.97 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.18 }}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                          item.is_available
                            ? "border-cafe-border/85 bg-white shadow-[0_6px_20px_rgba(28,20,17,0.03)] dark:bg-[#1C1714]"
                            : "border-rose-200/70 bg-rose-50/40 opacity-80 dark:border-rose-900/40 dark:bg-rose-950/20"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-cafe-well">
                            {img ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={img} alt={item.name} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-cafe-muted">
                                <Coffee className="h-5 w-5" />
                              </div>
                            )}
                            {item.is_featured && (
                              <span
                                title="پیشنهاد ویژه باریستا"
                                className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-md bg-[#4E633A] text-[#FAF7F2] dark:bg-[#6A843F]"
                              >
                                <Star className="h-3 w-3 fill-current" />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-sm font-black text-cafe-fg">
                                {toPersianDigits(item.name)}
                              </p>
                              {item.badge && (
                                <span className="rounded-md bg-[#4E633A]/12 px-1.5 py-0.5 text-[10px] font-extrabold text-[#4E633A] dark:bg-[#6A843F]/20 dark:text-[#A3C277]">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs font-black tabular-nums text-[#4E633A] dark:text-[#A3C277]">
                              {formatToman(item.price_toman)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-dashed border-cafe-border pt-3">
                          {/* Tactile Stock Toggle Switch */}
                          <button
                            type="button"
                            onClick={() => void handleToggleAvailability(item)}
                            className={`flex flex-1 cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-black transition ${
                              item.is_available
                                ? "bg-[#4E633A]/12 text-[#4E633A] hover:bg-[#4E633A]/18 dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                                : "bg-rose-100 text-rose-900 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-200"
                            }`}
                          >
                            <span>{item.is_available ? "موجود در منو" : "ناموجود"}</span>
                            <span
                              dir="ltr"
                              className={`flex h-4 w-7 items-center rounded-md p-0.5 transition ${
                                item.is_available
                                  ? "justify-end bg-[#4E633A] dark:bg-[#6A843F]"
                                  : "justify-start bg-rose-400 dark:bg-rose-700"
                              }`}
                            >
                              <span className="h-3 w-3 rounded-sm bg-white shadow-sm" />
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditItemModal(item)}
                            title="ویرایش سریع"
                            aria-label={`ویرایش ${item.name}`}
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-cafe-well text-[#4E633A] transition hover:border-[#4E633A] dark:text-[#A3C277]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          {user?.role === "admin" && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteItem(item.id)}
                              title="حذف آیتم"
                              aria-label="حذف"
                              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50/70 text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TABLES & SALES */}
        {activeTab === "tables" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            {/* 1. MINIMAL CREATIVE SALES OVERVIEW */}
            {summary && salesMetrics && (
              <section className="relative overflow-hidden rounded-3xl border border-cafe-border/80 bg-white/85 p-5 shadow-[0_12px_34px_rgba(28,20,17,0.04)] backdrop-blur-md transition-colors duration-300 sm:p-6 dark:border-[#2C241E] dark:bg-[#1C1714]/90 dark:shadow-[0_16px_38px_rgba(0,0,0,0.38)]">
                {/* Top Minimal Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#4E633A]/15 text-[#4E633A] dark:bg-[#6A843F]/25 dark:text-[#A3C277]">
                      <BarChart3 className="h-4 w-4" />
                    </div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-black text-cafe-fg">فروش کافه</h2>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#4E633A]/12 px-2 py-0.5 text-[10px] font-black text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]">
                        <motion.span
                          animate={{ opacity: [1, 0.35, 1], scale: [1, 0.85, 1] }}
                          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                          className="h-1.5 w-1.5 rounded-xs bg-[#4E633A] dark:bg-[#A3C277]"
                        />
                        <span>زنده</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Sliding Period Switcher */}
                    <div className="relative inline-flex shrink-0 rounded-2xl border border-cafe-border/80 bg-cafe-well p-1">
                      {(
                        [
                          { days: 1, label: "امروز" },
                          { days: 7, label: "هفته" },
                          { days: 30, label: "ماه" },
                        ] as const
                      ).map((opt) => {
                        const active = reportDays === opt.days;
                        return (
                          <button
                            key={opt.days}
                            type="button"
                            onClick={() => void handleChangeReportDays(opt.days)}
                            className={`relative z-10 cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-black transition-colors ${
                              active ? "text-cafe-cta-fg" : "text-cafe-muted hover:text-cafe-fg"
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="salesPeriodPill"
                                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                                className="absolute inset-0 -z-10 rounded-xl bg-cafe-cta shadow-xs"
                              />
                            )}
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => setModal("hours")}
                      title="تنظیم ساعت سفارش‌گیری"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border border-cafe-border/80 bg-cafe-well px-3 py-2 text-xs font-extrabold text-cafe-fg transition hover:border-cafe-accent"
                    >
                      <Clock className="h-3.5 w-3.5 text-cafe-olive" />
                      <span className="tabular-nums">
                        {settings?.opening_time && settings?.closing_time
                          ? `${settings.opening_time} تا ${settings.closing_time}`
                          : "24 ساعته"}
                      </span>
                    </motion.button>
                  </div>
                </div>

                {/* Clean 3-Column Airy Bento Body */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={reportDays}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-5 grid grid-cols-1 gap-5 border-t border-cafe-border/55 pt-5 lg:grid-cols-12 lg:items-center dark:border-[#2C241E]"
                  >
                    {/* Col 1: Hero Revenue Number */}
                    <div className="lg:col-span-4">
                      <p className="text-xs font-bold text-cafe-muted">فروش کل ثبت‌شده</p>
                      <p className="mt-1 text-3xl font-black tracking-tight tabular-nums text-cafe-fg">
                        {formatToman(salesMetrics.gross)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-extrabold text-cafe-muted">
                        <span className="rounded-lg bg-cafe-well px-2 py-0.5 text-cafe-fg tabular-nums">
                          {formatNumberFa(salesMetrics.paid)} سفارش موفق
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          میانگین هر فاکتور {formatToman(salesMetrics.aov)}
                        </span>
                      </div>
                    </div>

                    {/* Col 2: Animated Payment Split Bar */}
                    <div className="space-y-2.5 lg:col-span-4 lg:border-x lg:border-cafe-border/55 lg:px-5 dark:lg:border-[#2C241E]">
                      <div className="flex items-center justify-between text-xs font-extrabold">
                        <span className="text-[#4E633A] dark:text-[#A3C277]">
                          آنلاین · {salesMetrics.onlinePct}%
                        </span>
                        <span className="text-[#C25E33] dark:text-[#E07A50]">
                          سر میز · {salesMetrics.tablePct}%
                        </span>
                      </div>

                      <div className="flex h-2.5 w-full overflow-hidden rounded-lg bg-cafe-well">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${salesMetrics.onlinePct}%` }}
                          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full bg-[#4E633A] dark:bg-[#6A843F]"
                        />
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${salesMetrics.tablePct}%` }}
                          transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full bg-[#C25E33]"
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-cafe-muted">
                        <span>{formatToman(salesMetrics.online)}</span>
                        <span>{formatToman(salesMetrics.payAtTable)}</span>
                      </div>
                    </div>

                    {/* Col 3: Top Seller Spotlight */}
                    <div className="lg:col-span-4">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-cafe-muted">
                          <motion.span
                            animate={{ scale: [1, 1.18, 1] }}
                            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                            className="inline-flex text-amber-500"
                          >
                            <Flame className="h-3.5 w-3.5" />
                          </motion.span>
                          <span>پرفروش‌ترین‌ها</span>
                        </span>
                        {salesMetrics.discount > 0 && (
                          <span className="text-[10px] font-extrabold text-cafe-accent tabular-nums">
                            تخفیف: {formatToman(salesMetrics.discount)}
                          </span>
                        )}
                      </div>

                      {salesMetrics.topItems.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {salesMetrics.topItems.slice(0, 3).map((item, idx) => (
                            <motion.div
                              key={item.name + idx}
                              initial={{ opacity: 0, scale: 0.92 }}
                              animate={{ opacity: 1, scale: 1 }}
                              transition={{ delay: idx * 0.06 }}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-black ${
                                idx === 0
                                  ? "border-amber-400/45 bg-amber-500/10 text-cafe-fg dark:border-amber-500/35 dark:bg-amber-500/15"
                                  : "border-cafe-border/70 bg-cafe-well/70 text-cafe-fg"
                              }`}
                            >
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-black tabular-nums ${
                                  idx === 0
                                    ? "bg-amber-500 text-white dark:bg-amber-400 dark:text-[#14110F]"
                                    : idx === 1
                                      ? "bg-stone-400 text-white dark:bg-stone-500"
                                      : "bg-[#C25E33]/85 text-white"
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <span className="max-w-[110px] truncate">{toPersianDigits(item.name)}</span>
                              <span className="rounded-md bg-white/70 px-1.5 py-0.5 text-[10px] tabular-nums text-cafe-muted dark:bg-black/25">
                                {formatNumberFa(item.quantity_sold)}×
                              </span>
                            </motion.div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs font-semibold text-cafe-muted">
                          هنوز فروشی در این بازه ثبت نشده
                        </p>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </section>
            )}

            {/* 2. MINIMAL LIVE FLOOR PLAN */}
            <section className="space-y-4">
              {/* Sleek Single-Bar Floor Header */}
              <div className="flex flex-col gap-3 rounded-3xl border border-cafe-border/80 bg-white/85 p-4 shadow-[0_8px_26px_rgba(28,20,17,0.03)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between dark:border-[#2C241E] dark:bg-[#1C1714]/90">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Armchair className="h-4 w-4 text-cafe-accent" />
                    <h2 className="text-sm font-black text-cafe-fg sm:text-base">پلان سالن</h2>
                    <span className="rounded-lg bg-cafe-well px-2 py-0.5 text-[11px] font-black tabular-nums text-cafe-muted">
                      {formatNumberFa(tableAnalytics.occupied)}/{formatNumberFa(tableAnalytics.total)} پر
                    </span>
                  </div>

                  {/* Animated Sliding Filter Pills */}
                  <div className="relative inline-flex flex-wrap items-center gap-1 rounded-2xl border border-cafe-border/70 bg-cafe-well p-1">
                    {[
                      { id: "all", label: "همه" },
                      { id: "active", label: `فعال (${formatNumberFa(tableAnalytics.occupied)})` },
                      ...(tableAnalytics.calling > 0
                        ? [{ id: "calling", label: `سالن‌دار (${formatNumberFa(tableAnalytics.calling)})` }]
                        : []),
                      { id: "free", label: `آزاد (${formatNumberFa(tableAnalytics.free)})` },
                    ].map((tab) => {
                      const active = tableStatusFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTableStatusFilter(tab.id as typeof tableStatusFilter)}
                          className={`relative z-10 cursor-pointer rounded-xl px-2.5 py-1 text-[11px] font-black transition-colors ${
                            active ? "text-cafe-cta-fg" : "text-cafe-muted hover:text-cafe-fg"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="tableFilterPill"
                              transition={{ type: "spring", stiffness: 420, damping: 32 }}
                              className="absolute inset-0 -z-10 rounded-xl bg-cafe-cta shadow-xs"
                            />
                          )}
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 sm:w-44 sm:flex-none">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cafe-muted" />
                    <input
                      type="text"
                      value={tableSearchQuery}
                      onChange={(e) => setTableSearchQuery(e.target.value)}
                      placeholder="جستجوی میز..."
                      className="w-full rounded-xl border border-cafe-border/80 bg-cafe-well py-1.5 pr-8 pl-7 text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent"
                    />
                    {tableSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setTableSearchQuery("")}
                        className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer text-cafe-muted hover:text-cafe-fg"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setModal("add_table")}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-cafe-cta px-3.5 py-2 text-xs font-black text-cafe-cta-fg shadow-xs transition hover:opacity-90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>میز جدید</span>
                  </motion.button>
                </div>
              </div>

              {/* Clean Animated Table Tiles Grid */}
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                <AnimatePresence mode="popLayout">
                  {filteredTables.map((t, idx) => {
                    const orderInfo = tableAnalytics.tableOrdersMap.get(t.id);
                    const calls = tableAnalytics.tableCallsMap.get(t.id);
                    const isCalling = Boolean(calls && calls.length > 0);
                    const hasReady = Boolean(orderInfo && orderInfo.readyCount > 0);
                    const hasActive = Boolean(orderInfo && orderInfo.activeCount > 0);
                    const isCopied = copiedTableId === t.id;

                    return (
                      <motion.div
                        key={t.id}
                        layout
                        initial={{ opacity: 0, y: 14, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.92 }}
                        transition={{
                          duration: 0.28,
                          delay: Math.min(idx * 0.035, 0.28),
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        whileHover={{ y: -4 }}
                        className={`group relative flex flex-col justify-between overflow-hidden rounded-3xl border bg-white/92 p-3.5 shadow-[0_6px_22px_rgba(28,20,17,0.035)] backdrop-blur-md transition-colors duration-300 dark:bg-[#1C1714]/92 ${
                          isCalling
                            ? "border-rose-400/80 ring-2 ring-rose-400/25 dark:border-rose-500/80"
                            : hasReady
                              ? "border-[#4E633A]/80 ring-2 ring-[#4E633A]/20 dark:border-[#6A843F]"
                              : hasActive
                                ? "border-amber-400/80 ring-2 ring-amber-400/20 dark:border-amber-500/70"
                                : "border-cafe-border/80 hover:border-cafe-accent/60"
                        }`}
                      >
                        {/* Top Animated Accent Strip for Active/Calling Tables */}
                        {(isCalling || hasReady || hasActive) && (
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                            className={`absolute inset-x-0 top-0 h-1 origin-right ${
                              isCalling
                                ? "bg-rose-500"
                                : hasReady
                                  ? "bg-[#4E633A] dark:bg-[#6A843F]"
                                  : "bg-amber-400"
                            }`}
                          />
                        )}

                        {/* Tile Header: Table Name + Minimal Live Dot */}
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-sm font-black text-cafe-fg sm:text-base">
                            {toPersianDigits(t.name)}
                          </h3>

                          {isCalling ? (
                            <motion.span
                              animate={{ rotate: [-12, 12, -8, 8, 0] }}
                              transition={{ duration: 1.2, repeat: Infinity, repeatDelay: 1.2 }}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-black text-rose-700 dark:text-rose-300"
                            >
                              <Bell className="h-3 w-3" />
                              <span>سالن‌دار</span>
                            </motion.span>
                          ) : hasReady ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-[#4E633A]/15 px-1.5 py-0.5 text-[10px] font-black text-[#4E633A] dark:bg-[#6A843F]/25 dark:text-[#A3C277]">
                              <Sparkles className="h-3 w-3" />
                              <span>آماده</span>
                            </span>
                          ) : hasActive ? (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-200">
                              <motion.span
                                animate={{ opacity: [1, 0.3, 1] }}
                                transition={{ duration: 1.4, repeat: Infinity }}
                                className="h-1.5 w-1.5 rounded-xs bg-amber-500"
                              />
                              <span>فعال</span>
                            </span>
                          ) : (
                            <span className="h-2 w-2 rounded-xs bg-emerald-500/45" title="آزاد و آماده" />
                          )}
                        </div>

                        {/* Tile Center: Clean QR Clickable Stage + Optional Active Order Line */}
                        <div className="my-3 flex flex-col items-center">
                          <motion.button
                            whileHover={{ scale: 1.05 }}
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => setPreviewQrTable(t)}
                            title="تنظیمات بارکد، چاپ استند و مدیریت میز"
                            className="relative flex h-20 w-20 cursor-pointer items-center justify-center rounded-2xl border border-cafe-border/80 bg-white p-2 shadow-xs transition group-hover:border-cafe-accent/70"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/proxy/api/v1/admin/cafe/tables/${t.id}/qr.svg`}
                              alt={`QR ${t.name}`}
                              className="h-full w-full object-contain"
                            />
                            <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-[#1C1411]/55 opacity-0 backdrop-blur-[1px] transition-opacity group-hover:opacity-100">
                              <QrCode className="h-5 w-5 text-[#FAF7F2]" />
                            </div>
                          </motion.button>

                          {isCalling && calls && calls[0] ? (
                            <p className="mt-2 truncate text-[11px] font-black text-rose-700 dark:text-rose-300">
                              {WAITER_REASON_LABEL[calls[0].reason] ?? "درخواست سالن‌دار"}
                            </p>
                          ) : orderInfo && (hasActive || hasReady) ? (
                            <p className="mt-2 truncate text-[11px] font-black tabular-nums text-cafe-fg">
                              {orderInfo.customerName ? `${orderInfo.customerName} · ` : ""}
                              <span className="text-cafe-accent">{formatToman(orderInfo.totalAmount)}</span>
                            </p>
                          ) : (
                            <p className="mt-2 text-[10px] font-bold text-cafe-muted">
                              آماده پذیرش · کلیک روی QR
                            </p>
                          )}
                        </div>

                        {/* Tile Footer: Minimal 2-Button + Copy Icon Row */}
                        <div className="flex items-center gap-1.5">
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => void handleDownloadPrintStand(t)}
                            title="دانلود استند آماده چاپ"
                            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl bg-cafe-cta py-1.5 text-[11px] font-black text-cafe-cta-fg transition hover:opacity-90"
                          >
                            <Download className="h-3 w-3" />
                            <span>استند</span>
                          </motion.button>

                          <Link
                            href={`/t/${t.qr_token}`}
                            target="_blank"
                            title="مشاهده منوی میز"
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-cafe-border bg-cafe-well px-2.5 py-1.5 text-[11px] font-black text-cafe-fg transition hover:border-cafe-accent"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>منو</span>
                          </Link>

                          <motion.button
                            whileTap={{ scale: 0.9 }}
                            type="button"
                            onClick={() => void handleCopyTableLink(t)}
                            title={isCopied ? "کپی شد!" : "کپی لینک منوی میز"}
                            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-cafe-well text-cafe-muted transition hover:border-cafe-accent hover:text-cafe-fg"
                          >
                            {isCopied ? (
                              <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </motion.button>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>

              {filteredTables.length === 0 && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="rounded-3xl border border-cafe-border/80 bg-white/75 p-8 text-center backdrop-blur-md dark:border-[#2C241E] dark:bg-[#1C1714]/75"
                >
                  <Armchair className="mx-auto h-9 w-9 text-cafe-muted/50" />
                  <p className="mt-2.5 text-sm font-black text-cafe-fg">میزی با این فیلتر پیدا نشد</p>
                  <button
                    type="button"
                    onClick={() => {
                      setTableSearchQuery("");
                      setTableStatusFilter("all");
                    }}
                    className="mt-3 inline-flex cursor-pointer items-center gap-1 rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-1.5 text-xs font-black text-cafe-fg"
                  >
                    نمایش همه میزها
                  </button>
                </motion.div>
              )}
            </section>
          </motion.div>
        )}

        {/* TAB 4: CAFE INFO, BRAND IDENTITY & PRIVATE FEEDBACK */}
        {activeTab === "info" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="grid gap-6 lg:grid-cols-12 lg:items-start"
          >
            {/* Panel 1: Cafe Brand Identity, Location & Live Preview */}
            <form
              onSubmit={handleSaveCafeInfo}
              className="space-y-5 rounded-3xl border border-cafe-border/80 bg-white/88 p-5 shadow-[0_12px_34px_rgba(28,20,17,0.04)] backdrop-blur-md transition-colors duration-300 sm:p-6 lg:col-span-7 dark:border-[#2C241E] dark:bg-[#1C1714]/92 dark:shadow-[0_16px_38px_rgba(0,0,0,0.38)]"
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#4E633A]/15 text-[#4E633A] dark:bg-[#6A843F]/25 dark:text-[#A3C277]">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <h2 className="text-base font-black text-cafe-fg">مشخصات کافه</h2>
                </div>

                <Link
                  href="/"
                  target="_blank"
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-cafe-border bg-cafe-well px-3 py-1.5 text-[11px] font-black text-cafe-fg transition hover:border-cafe-accent"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>ویترین</span>
                </Link>
              </div>

              {/* Live Brand Identity Preview + Logo Uploader */}
              <div className="relative overflow-hidden rounded-2xl border border-cafe-border/80 bg-gradient-to-l from-[#4E633A]/[0.07] via-cafe-well/70 to-cafe-well/40 p-4 dark:from-[#6A843F]/15 dark:via-[#221C18] dark:to-[#1C1714]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <motion.div
                      whileHover={{ scale: 1.04 }}
                      className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#1C1411] text-[#FAF7F2] shadow-sm ring-1 ring-black/5 dark:bg-[#2A201B] dark:text-[#F5EFE6] dark:ring-white/10"
                    >
                      {adminLogoSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={adminLogoSrc}
                          alt="لوگوی کافه"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Coffee className="h-6 w-6" />
                      )}
                    </motion.div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-cafe-fg">
                        {infoSiteName.trim() || "نام کافه"}
                      </p>
                      {infoHoursText.trim() && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-extrabold text-[#4E633A] dark:text-[#A3C277]">
                          <Clock className="h-3 w-3" />
                          <span className="truncate">{toPersianDigits(infoHoursText)}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <motion.label
                      whileTap={{ scale: 0.96 }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-cafe-cta px-3.5 py-2 text-xs font-black text-cafe-cta-fg shadow-xs transition hover:opacity-90"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>{uploadingLogo ? "در حال آپلود..." : "تغییر لوگو"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                    </motion.label>
                    {infoLogoUrl && (
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        type="button"
                        onClick={() => setInfoLogoUrl("")}
                        title="حذف لوگو"
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </motion.button>
                    )}
                  </div>
                </div>
              </div>

              {/* Core Identity Field */}
              <div>
                <label className="mb-1.5 block text-xs font-black text-cafe-fg">نام کافه</label>
                <input
                  type="text"
                  required
                  value={infoSiteName}
                  onChange={(e) => setInfoSiteName(e.target.value)}
                  placeholder="مثلاً: کافه وایب"
                  className="w-full rounded-2xl border border-cafe-border/80 bg-cafe-well px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent focus:bg-cafe-card"
                />
              </div>

              {/* Address & Location */}
              <div className="grid gap-3.5 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label className="mb-1.5 block text-xs font-black text-cafe-fg">آدرس کافه</label>
                  <input
                    type="text"
                    value={infoAddress}
                    onChange={(e) => setInfoAddress(e.target.value)}
                    placeholder="تهران، خیابان ولیعصر، پلاک 124"
                    className="w-full rounded-2xl border border-cafe-border/80 bg-cafe-well px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent focus:bg-cafe-card"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="mb-1.5 block text-xs font-black text-cafe-fg">
                    لوکیشن (گوگل‌مپ)
                  </label>
                  <input
                    dir="ltr"
                    style={{ direction: "ltr", textAlign: "left" }}
                    type="url"
                    value={infoMapUrl}
                    onChange={(e) => setInfoMapUrl(e.target.value)}
                    placeholder="https://maps.google.com/?q=35.7575,51.4100"
                    className="w-full rounded-2xl border border-cafe-border/80 bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent focus:bg-cafe-card"
                  />
                </div>
              </div>

              {/* Contact, Hours & Social */}
              <div className="grid gap-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-black text-cafe-fg">
                    شماره تماس
                  </label>
                  <input
                    dir="ltr"
                    style={{ direction: "ltr", textAlign: "left" }}
                    type="text"
                    value={infoPhone}
                    onChange={(e) => setInfoPhone(e.target.value)}
                    placeholder="021-88441122"
                    className="w-full rounded-2xl border border-cafe-border/80 bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold tabular-nums text-cafe-fg outline-none transition focus:border-cafe-accent focus:bg-cafe-card"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-black text-cafe-fg">
                    ساعت کاری
                  </label>
                  <input
                    type="text"
                    value={infoHoursText}
                    onChange={(e) => setInfoHoursText(e.target.value)}
                    placeholder="همه‌روزه 8 تا 23:30"
                    className="w-full rounded-2xl border border-cafe-border/80 bg-cafe-well px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent focus:bg-cafe-card"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-black text-cafe-fg">
                    اینستاگرام
                  </label>
                  <input
                    dir="ltr"
                    style={{ direction: "ltr", textAlign: "left" }}
                    type="url"
                    value={infoInstagram}
                    onChange={(e) => setInfoInstagram(e.target.value)}
                    placeholder="https://instagram.com/..."
                    className="w-full rounded-2xl border border-cafe-border/80 bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent focus:bg-cafe-card"
                  />
                </div>
              </div>

              {/* Landing Page Flanking Side Photos */}
              <div className="space-y-2.5 border-t border-cafe-border/60 pt-4 dark:border-[#2C241E]">
                <p className="text-xs font-black text-cafe-fg">تصاویر صفحه اصلی</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      {
                        side: "right" as const,
                        label: "سمت راست",
                        value: infoHeroRightImage,
                        fallback: "/gallery/cafe-interior.jpg",
                        busy: uploadingHeroRight,
                        onClear: () => setInfoHeroRightImage(""),
                      },
                      {
                        side: "left" as const,
                        label: "سمت چپ",
                        value: infoHeroLeftImage,
                        fallback: "/gallery/cafe-corner.jpg",
                        busy: uploadingHeroLeft,
                        onClear: () => setInfoHeroLeftImage(""),
                      },
                    ] as const
                  ).map((slot) => {
                    const previewSrc = resolveMediaUrl(slot.value) || slot.fallback;
                    return (
                      <div
                        key={slot.side}
                        className="flex items-center justify-between gap-2.5 rounded-2xl border border-cafe-border/80 bg-cafe-well/65 p-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-cafe-border bg-cafe-card">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={previewSrc}
                              alt={slot.label}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <p className="truncate text-xs font-black text-cafe-fg">{slot.label}</p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-cafe-border bg-cafe-card px-2.5 py-1.5 text-[11px] font-black text-cafe-fg transition hover:border-cafe-accent">
                            <ImagePlus className="h-3 w-3" />
                            <span>{slot.busy ? "..." : "تغییر"}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={(e) => void handleHeroImageUpload(slot.side, e)}
                              className="hidden"
                            />
                          </label>
                          {slot.value && (
                            <button
                              type="button"
                              onClick={slot.onClear}
                              title="بازگشت به پیش‌فرض"
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Expandable Optional Details (Coffee Roast & Guest WiFi) */}
              <div className="space-y-3 border-t border-cafe-border/60 pt-4 dark:border-[#2C241E]">
                <div className="flex flex-wrap gap-2">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setShowRoastField((prev) => !prev)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-black transition ${
                      showRoastField
                        ? "border-[#4E633A] bg-[#4E633A]/12 text-[#4E633A] dark:border-[#6A843F] dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                        : "border-cafe-border bg-cafe-well text-cafe-fg hover:border-cafe-accent"
                    }`}
                  >
                    <Coffee className="h-3.5 w-3.5" />
                    <span>دانه قهوه امروز</span>
                    {infoRoastOrigin.trim() && (
                      <span className="rounded-md bg-[#4E633A]/15 px-1.5 py-0.5 text-[10px] font-black text-[#4E633A] dark:bg-[#6A843F]/25 dark:text-[#A3C277]">
                        ثبت‌شده
                      </span>
                    )}
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setShowWifiFields((prev) => !prev)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-black transition ${
                      showWifiFields
                        ? "border-[#4E633A] bg-[#4E633A]/12 text-[#4E633A] dark:border-[#6A843F] dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                        : "border-cafe-border bg-cafe-well text-cafe-fg hover:border-cafe-accent"
                    }`}
                  >
                    <Wifi className="h-3.5 w-3.5" />
                    <span>وای‌فای مهمان کافه</span>
                    {infoWifiSsid.trim() && (
                      <span className="rounded-md bg-[#4E633A]/15 px-1.5 py-0.5 text-[10px] font-black text-[#4E633A] dark:bg-[#6A843F]/25 dark:text-[#A3C277]">
                        فعال
                      </span>
                    )}
                  </motion.button>
                </div>

                <AnimatePresence initial={false}>
                  {showRoastField && (
                    <motion.div
                      key="roast-field"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22 }}
                      className="overflow-hidden"
                    >
                      <div className="rounded-2xl border border-cafe-border/80 bg-cafe-well/70 p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                          <label className="inline-flex items-center gap-1.5 text-xs font-black text-cafe-fg">
                            <Coffee className="h-3.5 w-3.5 text-cafe-accent" />
                            <span>دانه قهوه امروز / برشته‌کاری</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setShowRoastField(false)}
                            className="cursor-pointer text-cafe-muted hover:text-cafe-fg"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={infoRoastOrigin}
                          onChange={(e) => setInfoRoastOrigin(e.target.value)}
                          placeholder="اتیوپی یرگاچف · برشته‌کاری روزانه"
                          className="w-full rounded-xl border border-cafe-border bg-cafe-card px-3.5 py-2.5 text-xs font-bold text-cafe-fg outline-none focus:border-cafe-accent"
                        />
                      </div>
                    </motion.div>
                  )}

                  {showWifiFields && (
                    <motion.div
                      key="wifi-fields"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22 }}
                      className="overflow-hidden"
                    >
                      <div className="rounded-2xl border border-cafe-border/80 bg-cafe-well/70 p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                          <label className="inline-flex items-center gap-1.5 text-xs font-black text-cafe-fg">
                            <Wifi className="h-3.5 w-3.5 text-[#4E633A] dark:text-[#A3C277]" />
                            <span>اطلاعات وای‌فای کافه</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setShowWifiFields(false)}
                            className="cursor-pointer text-cafe-muted hover:text-cafe-fg"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <input
                            dir="ltr"
                            style={{ direction: "ltr", textAlign: "left" }}
                            type="text"
                            value={infoWifiSsid}
                            onChange={(e) => setInfoWifiSsid(e.target.value)}
                            placeholder="نام شبکه (SSID)"
                            className="w-full rounded-xl border border-cafe-border bg-cafe-card px-3.5 py-2.5 text-left text-xs font-bold text-cafe-fg outline-none focus:border-cafe-accent"
                          />
                          <input
                            dir="ltr"
                            style={{ direction: "ltr", textAlign: "left" }}
                            type="text"
                            value={infoWifiPass}
                            onChange={(e) => setInfoWifiPass(e.target.value)}
                            placeholder="رمز وای‌فای"
                            className="w-full rounded-xl border border-cafe-border bg-cafe-card px-3.5 py-2.5 text-left text-xs font-bold text-cafe-fg outline-none focus:border-cafe-accent"
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <motion.button
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={savingInfo}
                className="w-full cursor-pointer rounded-2xl bg-cafe-cta py-3.5 text-sm font-black text-cafe-cta-fg shadow-sm transition hover:opacity-92 disabled:opacity-50"
              >
                {savingInfo ? "در حال ذخیره تغییرات..." : "ذخیره مشخصات کافه"}
              </motion.button>
            </form>

            {/* Panel 2: Private Customer Feedback & Satisfaction Analytics */}
            <div className="space-y-4 rounded-3xl border border-cafe-border/80 bg-white/88 p-5 shadow-[0_12px_34px_rgba(28,20,17,0.04)] backdrop-blur-md transition-colors duration-300 sm:p-6 lg:col-span-5 dark:border-[#2C241E] dark:bg-[#1C1714]/92 dark:shadow-[0_16px_38px_rgba(0,0,0,0.38)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-cafe-accent/15 text-cafe-accent">
                    <MessageSquareHeart className="h-4 w-4" />
                  </div>
                  <h2 className="text-base font-black text-cafe-fg">نظرات مشتریان</h2>
                </div>
                {feedbackStats.pendingFollowUp > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-xl bg-amber-500/15 px-2.5 py-1 text-[11px] font-black text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                    <motion.span
                      animate={{ opacity: [1, 0.3, 1] }}
                      transition={{ duration: 1.5, repeat: Infinity }}
                      className="h-1.5 w-1.5 rounded-xs bg-amber-500"
                    />
                    <span className="tabular-nums">{formatNumberFa(feedbackStats.pendingFollowUp)} پیگیری</span>
                  </span>
                )}
              </div>

              {feedbacks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-cafe-border py-12 text-center">
                  <MessageSquareHeart className="mx-auto h-8 w-8 text-cafe-muted/50" />
                  <p className="mt-2.5 text-xs font-black text-cafe-fg">هنوز نظری ثبت نشده است</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Animated CSAT & Sentiment Breakdown Card */}
                  <div className="space-y-3 rounded-2xl border border-cafe-border/80 bg-cafe-well/65 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300">
                          <Star className="h-5 w-5 fill-current" />
                        </div>
                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-2xl font-black tabular-nums text-cafe-fg">
                              {feedbackAvgScore}
                            </span>
                            <span className="text-xs font-bold text-cafe-muted">از 5</span>
                          </div>
                          <p className="text-[11px] font-bold tabular-nums text-cafe-muted">
                            از مجموع {formatNumberFa(feedbackStats.total)} نظر ثبت‌شده
                          </p>
                        </div>
                      </div>

                      <div className="text-left text-[11px] font-extrabold tabular-nums">
                        <p className="text-[#4E633A] dark:text-[#A3C277]">
                          {feedbackStats.greatPct}% رضایت عالی
                        </p>
                        {feedbackStats.okay + feedbackStats.poor > 0 && (
                          <p className="text-cafe-muted">
                            {formatNumberFa(feedbackStats.okay)} معمولی · {formatNumberFa(feedbackStats.poor)} ضعیف
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Animated 3-Color Sentiment Progress Bar */}
                    <div className="flex h-2 w-full overflow-hidden rounded-md bg-cafe-card">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${feedbackStats.greatPct}%` }}
                        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                        className="h-full bg-[#4E633A] dark:bg-[#6A843F]"
                      />
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${feedbackStats.okayPct}%` }}
                        transition={{ duration: 0.65, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                        className="h-full bg-amber-400"
                      />
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${feedbackStats.poorPct}%` }}
                        transition={{ duration: 0.65, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
                        className="h-full bg-rose-500"
                      />
                    </div>
                  </div>

                  {/* Sliding Feedback Filter Pills */}
                  <div className="relative inline-flex w-full items-center gap-1 rounded-2xl border border-cafe-border/70 bg-cafe-well p-1">
                    {(
                      [
                        { id: "all", label: `همه (${formatNumberFa(feedbackStats.total)})` },
                        {
                          id: "pending",
                          label: `نیاز به پیگیری (${formatNumberFa(feedbackStats.pendingFollowUp)})`,
                        },
                        { id: "great", label: `عالی (${formatNumberFa(feedbackStats.great)})` },
                      ] as const
                    ).map((tab) => {
                      const active = feedbackFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFeedbackFilter(tab.id)}
                          className={`relative z-10 flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-black transition-colors ${
                            active ? "text-cafe-cta-fg" : "text-cafe-muted hover:text-cafe-fg"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="feedbackFilterPill"
                              transition={{ type: "spring", stiffness: 420, damping: 32 }}
                              className="absolute inset-0 -z-10 rounded-xl bg-cafe-cta shadow-xs"
                            />
                          )}
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Animated Feedback Cards List */}
                  <div className="max-h-[440px] space-y-2.5 overflow-y-auto pl-0.5">
                    <AnimatePresence mode="popLayout">
                      {filteredFeedbacks.length === 0 ? (
                        <motion.p
                          key="empty-fb"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="py-8 text-center text-xs font-bold text-cafe-muted"
                        >
                          نظری در این دسته وجود ندارد
                        </motion.p>
                      ) : (
                        filteredFeedbacks.map((fb, idx) => {
                          const needsFollowUp = fb.rating === "okay" || fb.rating === "poor";
                          const accentBar =
                            fb.rating === "great"
                              ? "bg-[#4E633A] dark:bg-[#6A843F]"
                              : fb.rating === "poor"
                                ? "bg-rose-500"
                                : "bg-amber-400";

                          return (
                            <motion.div
                              key={fb.id}
                              layout
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95 }}
                              transition={{
                                duration: 0.24,
                                delay: Math.min(idx * 0.035, 0.2),
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className={`relative overflow-hidden rounded-2xl border p-3.5 pr-4 text-xs transition ${
                                fb.rating === "poor" && !fb.resolved
                                  ? "border-rose-200/90 bg-rose-50/70 dark:border-rose-800/60 dark:bg-rose-950/35"
                                  : "border-cafe-border/80 bg-cafe-well/60"
                              }`}
                            >
                              {/* Right Sentiment Strip */}
                              <span className={`absolute inset-y-0 right-0 w-1 ${accentBar}`} />

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 font-black text-cafe-fg">
                                  <span>{fb.customer_name?.trim() || "مهمان کافه"}</span>
                                  {fb.customer_phone && (
                                    <>
                                      <span className="text-cafe-muted">·</span>
                                      <a
                                        href={`tel:${fb.customer_phone}`}
                                        dir="ltr"
                                        className="text-[11px] font-black tabular-nums text-cafe-accent hover:underline"
                                      >
                                        {toPersianDigits(fb.customer_phone)}
                                      </a>
                                    </>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`rounded-lg px-2 py-0.5 text-[10px] font-black ${
                                      fb.rating === "great"
                                        ? "bg-[#4E633A]/15 text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]"
                                        : fb.rating === "poor"
                                          ? "bg-rose-500/15 text-rose-800 dark:text-rose-300"
                                          : "bg-amber-500/15 text-amber-900 dark:text-amber-200"
                                    }`}
                                  >
                                    {fb.rating === "great"
                                      ? "عالی"
                                      : fb.rating === "okay"
                                        ? "معمولی"
                                        : "ضعیف"}
                                  </span>

                                  {needsFollowUp && (
                                    <motion.button
                                      whileTap={{ scale: 0.94 }}
                                      type="button"
                                      onClick={() => void handleToggleFeedbackResolved(fb.id)}
                                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-black transition ${
                                        fb.resolved
                                          ? "bg-[#4E633A]/15 text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]"
                                          : "bg-cafe-cta text-cafe-cta-fg hover:opacity-90"
                                      }`}
                                    >
                                      {fb.resolved && <Check className="h-3 w-3 stroke-[2.5]" />}
                                      <span>{fb.resolved ? "پیگیری شد" : "ثبت پیگیری"}</span>
                                    </motion.button>
                                  )}
                                </div>
                              </div>

                              {fb.comment && (
                                <p className="mt-2 leading-relaxed font-extrabold text-cafe-fg">
                                  {fb.comment}
                                </p>
                              )}
                            </motion.div>
                          );
                        })
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </main>

      {/* Modals */}
      <AnimatePresence>
        {modal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setModal(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          >
            <motion.div
              initial={{ y: 36, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 24, opacity: 0, scale: 0.98 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-cafe-border bg-[#FAF9F6] p-6 text-cafe-fg shadow-2xl sm:rounded-3xl dark:bg-[#181411]"
            >
              <div className="mb-5 flex items-center justify-between">
                <h3 className="text-base font-black text-cafe-fg">
                  {modal === "add_item" && "افزودن آیتم جدید"}
                  {modal === "edit_item" && "ویرایش آیتم منو"}
                  {modal === "add_category" && "افزودن دسته‌بندی"}
                  {modal === "discounts" && "مدیریت کدهای تخفیف"}
                  {modal === "add_table" && "ساخت میز جدید"}
                  {modal === "hours" && "ساعت کاری سفارش‌گیری"}
                </h3>
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-cafe-well text-cafe-fg"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {(modal === "add_item" || modal === "edit_item") && (
                <form onSubmit={handleSaveItem} className="space-y-3.5">
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                      دسته‌بندی
                    </label>
                    <select
                      value={itemCatId}
                      onChange={(e) => setItemCatId(e.target.value)}
                      required
                      className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none focus:border-cafe-accent"
                    >
                      <option value="">انتخاب دسته‌بندی...</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                      نام محصول
                    </label>
                    <input
                      type="text"
                      required
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder="مثلاً لاته فندوق"
                      className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none focus:border-cafe-accent"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                      توضیح کوتاه (اختیاری)
                    </label>
                    <input
                      type="text"
                      value={itemDesc}
                      onChange={(e) => setItemDesc(e.target.value)}
                      placeholder="مثلاً اسپرسو دبل با شیر تازه"
                      className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-xs font-bold text-cafe-fg outline-none focus:border-cafe-accent"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                        قیمت (تومان)
                      </label>
                      <input
                        dir="ltr"
                        style={{ direction: "ltr", textAlign: "left" }}
                        type="number"
                        required
                        min={1000}
                        value={itemPrice}
                        onChange={(e) => setItemPrice(e.target.value)}
                        placeholder="95000"
                        className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold tabular-nums text-cafe-fg outline-none focus:border-cafe-accent"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                        برچسب (اختیاری)
                      </label>
                      <input
                        type="text"
                        value={itemBadge}
                        onChange={(e) => setItemBadge(e.target.value)}
                        placeholder="مثلاً ویژه فصل"
                        className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-xs font-bold text-cafe-fg outline-none focus:border-cafe-accent"
                      />
                    </div>
                  </div>

                  {/* Photo Upload + Preset Cafe Icons */}
                  <div className="space-y-2.5 rounded-2xl border border-dashed border-cafe-border bg-cafe-well p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-cafe-cta px-3.5 py-2 text-xs font-extrabold text-cafe-cta-fg transition hover:opacity-90">
                        <ImagePlus className="h-4 w-4" />
                        <span>{uploadingPhoto ? "تبدیل به WebP..." : "انتخاب عکس از دستگاه"}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>

                      {itemImageUrl && (
                        <div className="flex items-center gap-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={resolveMediaUrl(itemImageUrl) ?? itemImageUrl}
                            alt="پیش‌نمایش"
                            className="h-10 w-10 rounded-xl border border-cafe-border object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setItemImageUrl("")}
                            className="cursor-pointer text-[11px] font-bold text-rose-700 dark:text-rose-300"
                          >
                            حذف تصویر
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-cafe-border pt-2.5">
                      <p className="mb-2 text-[11px] font-extrabold text-cafe-muted">
                        یا انتخاب از آیکون‌های آماده کافه:
                      </p>
                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                        {PRESET_CAFE_ICONS.map((preset) => {
                          const selected = itemImageUrl === preset.url;
                          return (
                            <button
                              key={preset.url}
                              type="button"
                              onClick={() => setItemImageUrl(preset.url)}
                              title={preset.label}
                                className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border p-1.5 transition ${
                                  selected
                                    ? "border-[#4E633A] bg-[#4E633A]/15 ring-1 ring-[#4E633A] dark:border-[#8FB063] dark:bg-[#6A843F]/20 dark:ring-[#8FB063]"
                                    : "border-cafe-border bg-white hover:border-[#4E633A] dark:bg-[#221C18]"
                                }`}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={preset.url}
                                  alt={preset.label}
                                  className="h-8 w-8 rounded-lg object-cover"
                                />
                                <span className="max-w-full truncate text-[9px] font-extrabold text-cafe-fg">
                                  {preset.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                  <button
                    type="button"
                    onClick={() => setItemFeatured((v) => !v)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border px-4 py-3 text-xs font-black transition ${
                      itemFeatured
                        ? "border-[#4E633A] bg-[#4E633A]/12 text-[#4E633A] dark:border-[#8FB063] dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                        : "border-cafe-border bg-white text-cafe-fg dark:bg-[#221C18]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Star className={`h-4 w-4 ${itemFeatured ? "fill-current" : ""}`} />
                      <span>نمایش در پیشنهاد ویژه باریستا</span>
                    </span>
                    <span
                      dir="ltr"
                      className={`flex h-4 w-7 items-center rounded-md p-0.5 transition ${
                        itemFeatured
                          ? "justify-end bg-[#4E633A] dark:bg-[#6A843F]"
                          : "justify-start bg-cafe-border"
                      }`}
                    >
                      <span className="h-3 w-3 rounded-sm bg-white shadow-sm" />
                    </span>
                  </button>

                  <button
                    type="submit"
                    className="w-full cursor-pointer rounded-xl bg-[#4E633A] py-3 text-sm font-black text-[#FAF7F2] transition hover:opacity-92 dark:bg-[#6A843F] dark:text-[#120E0C]"
                  >
                    {modal === "edit_item" ? "ذخیره تغییرات" : "ذخیره در منو"}
                  </button>
                </form>
              )}

              {modal === "add_category" && (
                <form onSubmit={handleCreateCategory} className="space-y-3.5">
                  <div>
                    <label className="mb-1.5 block text-xs font-extrabold text-cafe-muted">
                      نام دسته‌بندی
                    </label>
                    <input
                      type="text"
                      required
                      value={catTitle}
                      onChange={(e) => setCatTitle(e.target.value)}
                      placeholder="مثلاً دمنوش‌های گیاهی"
                      className="w-full rounded-xl border border-cafe-border bg-white px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none focus:border-[#4E633A] dark:bg-[#221C18]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full cursor-pointer rounded-xl bg-[#4E633A] py-3 text-sm font-black text-[#FAF7F2] transition hover:opacity-92 dark:bg-[#6A843F] dark:text-[#120E0C]"
                  >
                    ثبت دسته‌بندی
                  </button>
                </form>
              )}

              {modal === "discounts" && (
                <div className="space-y-4">
                  <form onSubmit={handleCreateDiscount} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                        کد تخفیف (حروف و اعداد انگلیسی)
                      </label>
                      <input
                        dir="ltr"
                        style={{ direction: "ltr", textAlign: "left" }}
                        type="text"
                        required
                        value={discCode}
                        onChange={(e) => setDiscCode(e.target.value.toUpperCase())}
                        placeholder="OFF20"
                        className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-black tracking-wider text-cafe-fg outline-none focus:border-cafe-accent"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                          نوع تخفیف
                        </label>
                        <select
                          value={discType}
                          onChange={(e) => setDiscType(e.target.value as DiscountType)}
                          className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3 py-2.5 text-xs font-extrabold text-cafe-fg outline-none focus:border-cafe-accent"
                        >
                          <option value="percent">درصدی (%)</option>
                          <option value="fixed_toman">مبلغ ثابت (تومان)</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                          {discType === "percent" ? "درصد تخفیف" : "مبلغ تخفیف (تومان)"}
                        </label>
                        <input
                          dir="ltr"
                          style={{ direction: "ltr", textAlign: "left" }}
                          type="number"
                          required
                          min={1}
                          value={discValue}
                          onChange={(e) => setDiscValue(e.target.value)}
                          placeholder={discType === "percent" ? "20" : "50000"}
                          className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold tabular-nums text-cafe-fg outline-none focus:border-cafe-accent"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                          حداقل مبلغ خرید (تومان)
                        </label>
                        <input
                          dir="ltr"
                          style={{ direction: "ltr", textAlign: "left" }}
                          type="number"
                          min={0}
                          value={discMinOrder}
                          onChange={(e) => setDiscMinOrder(e.target.value)}
                          placeholder="0 (بدون محدودیت)"
                          className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-bold tabular-nums text-cafe-fg outline-none focus:border-cafe-accent"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                          سقف تعداد مصرف (اختیاری)
                        </label>
                        <input
                          dir="ltr"
                          style={{ direction: "ltr", textAlign: "left" }}
                          type="number"
                          min={1}
                          value={discMaxUses}
                          onChange={(e) => setDiscMaxUses(e.target.value)}
                          placeholder="نامحدود"
                          className="w-full rounded-xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-bold tabular-nums text-cafe-fg outline-none focus:border-cafe-accent"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full cursor-pointer rounded-xl bg-cafe-cta py-3 text-xs font-black text-cafe-cta-fg transition hover:opacity-90"
                    >
                      ایجاد کد تخفیف
                    </button>
                  </form>

                  {discounts.length > 0 && (
                    <div className="space-y-1.5 border-t border-cafe-border pt-3 text-xs">
                      {discounts.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between rounded-xl border border-cafe-border bg-cafe-well px-3 py-2"
                        >
                          <span dir="ltr" className="font-black text-cafe-fg">
                            {d.code}
                          </span>
                          <span className="font-bold tabular-nums text-cafe-muted">
                            {d.discount_type === "percent"
                              ? `${toPersianDigits(d.value)}%`
                              : formatToman(d.value)}{" "}
                            · مصرف: {toPersianDigits(d.used_count)}
                            {d.max_uses ? `/${toPersianDigits(d.max_uses)}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {modal === "add_table" && (
                <div className="space-y-4">
                  <form onSubmit={handleCreateTable} className="space-y-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-extrabold text-cafe-muted">
                        نام یا شماره میز
                      </label>
                      <input
                        type="text"
                        required
                        value={tableName}
                        onChange={(e) => setTableName(e.target.value)}
                        placeholder="مثلاً میز 11 یا میز تراس"
                        className="w-full rounded-2xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-xs font-extrabold text-cafe-fg outline-none transition focus:border-cafe-accent"
                      />
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      type="submit"
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-cafe-cta py-3 text-sm font-black text-cafe-cta-fg shadow-xs transition hover:opacity-90"
                    >
                      <QrCode className="h-4 w-4" />
                      <span>ایجاد میز و تولید بارکد QR</span>
                    </motion.button>
                  </form>

                  <div className="space-y-2.5 border-t border-cafe-border/70 pt-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-black text-cafe-fg">ساخت گروهی میزهای سالن</p>
                      <span className="text-[10px] font-bold text-cafe-muted">تولید خودکار بارکد</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <motion.button
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        disabled={creatingBulk}
                        onClick={() => void handleBulkCreateTables(1, 10)}
                        className="flex cursor-pointer flex-col items-center gap-1 rounded-2xl border border-[#4E633A]/35 bg-[#4E633A]/10 px-3 py-3 text-center transition hover:bg-[#4E633A] hover:text-[#FAF7F2] disabled:opacity-50 dark:border-[#6A843F]/40 dark:bg-[#6A843F]/15 dark:hover:bg-[#6A843F] dark:hover:text-[#120E0C]"
                      >
                        <Armchair className="h-4 w-4" />
                        <span className="text-xs font-black">
                          {creatingBulk ? "در حال ساخت..." : "میزهای 1 تا 10"}
                        </span>
                      </motion.button>
                      <motion.button
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        disabled={creatingBulk}
                        onClick={() => void handleBulkCreateTables(1, 20)}
                        className="flex cursor-pointer flex-col items-center gap-1 rounded-2xl border border-cafe-border bg-cafe-well px-3 py-3 text-center text-cafe-fg transition hover:border-cafe-accent disabled:opacity-50"
                      >
                        <Armchair className="h-4 w-4 text-cafe-accent" />
                        <span className="text-xs font-black">
                          {creatingBulk ? "در حال ساخت..." : "میزهای 1 تا 20"}
                        </span>
                      </motion.button>
                    </div>
                  </div>
                </div>
              )}

              {modal === "hours" && (
                <form onSubmit={handleSaveHours} className="space-y-4">
                  {/* Quick Hour Presets */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-extrabold text-cafe-muted">انتخاب سریع</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { label: "08:00 تا 23:30", open: "08:00", close: "23:30" },
                        { label: "09:00 تا 24:00", open: "09:00", close: "23:59" },
                        { label: "24 ساعته", open: "", close: "" },
                      ].map((preset) => {
                        const isSelected = openTimeInput === preset.open && closeTimeInput === preset.close;
                        return (
                          <motion.button
                            key={preset.label}
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => {
                              setOpenTimeInput(preset.open);
                              setCloseTimeInput(preset.close);
                            }}
                            className={`cursor-pointer rounded-xl border px-2 py-2 text-[11px] font-black tabular-nums transition ${
                              isSelected
                                ? "border-[#4E633A] bg-[#4E633A]/15 text-[#4E633A] dark:border-[#6A843F] dark:bg-[#6A843F]/22 dark:text-[#A3C277]"
                                : "border-cafe-border bg-cafe-well text-cafe-muted hover:text-cafe-fg"
                            }`}
                          >
                            {preset.label}
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                        ساعت شروع
                      </label>
                      <input
                        dir="ltr"
                        style={{ direction: "ltr", textAlign: "left" }}
                        type="text"
                        value={openTimeInput}
                        onChange={(e) => setOpenTimeInput(e.target.value)}
                        placeholder="08:00"
                        className="w-full rounded-2xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold tabular-nums text-cafe-fg outline-none transition focus:border-cafe-accent"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-extrabold text-cafe-muted">
                        ساعت پایان
                      </label>
                      <input
                        dir="ltr"
                        style={{ direction: "ltr", textAlign: "left" }}
                        type="text"
                        value={closeTimeInput}
                        onChange={(e) => setCloseTimeInput(e.target.value)}
                        placeholder="23:30"
                        className="w-full rounded-2xl border border-cafe-border bg-cafe-well px-3.5 py-2.5 text-left text-xs font-extrabold tabular-nums text-cafe-fg outline-none transition focus:border-cafe-accent"
                      />
                    </div>
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="submit"
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-cafe-cta py-3 text-sm font-black text-cafe-cta-fg shadow-xs transition hover:opacity-90"
                  >
                    <Clock className="h-4 w-4" />
                    <span>ذخیره ساعت کاری</span>
                  </motion.button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Table QR Preview & Print Stand Modal */}
      <AnimatePresence>
        {previewQrTable && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewQrTable(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          >
            <motion.div
              initial={{ y: 32, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-3xl border border-cafe-border bg-cafe-card p-6 text-center text-cafe-fg shadow-2xl sm:rounded-3xl"
            >
              <div className="mb-4 flex items-center justify-between">
                <div className="text-right">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-cafe-fg">
                      {toPersianDigits(previewQrTable.name)}
                    </h3>
                    {(() => {
                      const info = tableAnalytics.tableOrdersMap.get(previewQrTable.id);
                      const isActive = Boolean(info && (info.activeCount > 0 || info.readyCount > 0));
                      return (
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-black ${
                            isActive
                              ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                              : "bg-[#4E633A]/12 text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-xs ${
                              isActive ? "bg-amber-500" : "bg-[#4E633A] dark:bg-[#A3C277]"
                            }`}
                          />
                          <span>{isActive ? "دارای سفارش فعال" : "آزاد و آماده"}</span>
                        </span>
                      );
                    })()}
                  </div>
                  <p className="mt-0.5 text-[11px] font-mono text-cafe-muted text-right" dir="ltr">
                    /t/{previewQrTable.qr_token.slice(0, 12)}...
                  </p>
                </div>
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  type="button"
                  onClick={() => setPreviewQrTable(null)}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-cafe-border bg-cafe-well text-cafe-fg"
                >
                  <X className="h-4 w-4" />
                </motion.button>
              </div>

              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 360, damping: 28 }}
                className="mx-auto my-3 flex h-52 w-52 items-center justify-center rounded-3xl border border-cafe-border bg-white p-3.5 shadow-xs"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/proxy/api/v1/admin/cafe/tables/${previewQrTable.id}/qr.svg`}
                  alt={`QR ${previewQrTable.name}`}
                  className="h-full w-full object-contain"
                />
              </motion.div>

              <div className="mt-4 space-y-2">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  onClick={() => void handleDownloadPrintStand(previewQrTable)}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-cafe-cta py-3 text-xs font-black text-cafe-cta-fg shadow-xs transition hover:opacity-90"
                >
                  <Download className="h-4 w-4" />
                  <span>دانلود استند آماده چاپ</span>
                </motion.button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyTableLink(previewQrTable)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cafe-border bg-cafe-well py-2.5 text-xs font-black text-cafe-fg transition hover:border-cafe-accent"
                  >
                    {copiedTableId === previewQrTable.id ? (
                      <>
                        <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-600">کپی شد!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>کپی لینک</span>
                      </>
                    )}
                  </button>

                  <Link
                    href={`/t/${previewQrTable.qr_token}`}
                    target="_blank"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cafe-border bg-cafe-well py-2.5 text-xs font-black text-cafe-fg transition hover:border-cafe-accent"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>مشاهده منو</span>
                  </Link>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={rotatingTableId === previewQrTable.id}
                    onClick={() => void handleRotateTableQr(previewQrTable)}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-cafe-border/80 bg-cafe-well/50 py-2 text-[11px] font-extrabold text-cafe-muted transition hover:text-cafe-fg disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${rotatingTableId === previewQrTable.id ? "animate-spin" : ""}`} />
                    <span>نوسازی بارکد</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteTable(previewQrTable)}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/60 py-2 text-[11px] font-extrabold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>حذف میز</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Translucent Mobile Icon Navbar */}
      <nav
        aria-label="ناوبری موبایل پنل مدیریت"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-5 sm:hidden"
      >
        <div className="pointer-events-auto grid w-full max-w-[264px] grid-cols-4 items-center gap-1.5 rounded-2xl border border-[#EBE3D5]/75 bg-white/50 p-1.5 shadow-[0_14px_34px_rgba(28,20,17,0.16)] backdrop-blur-2xl backdrop-saturate-150 dark:border-[rgba(255,240,225,0.14)] dark:bg-[#1C1613]/55 dark:shadow-[0_18px_40px_rgba(0,0,0,0.55)]">
          {(
            [
              {
                id: "queue" as AdminTab,
                label: "سفارش‌ها",
                badge: queueOrders.length > 0 ? queueOrders.length : null,
                icon: Coffee,
              },
              { id: "menu" as AdminTab, label: "منو و موجودی", badge: null, icon: UtensilsCrossed },
              { id: "tables" as AdminTab, label: "میزها و فروش", badge: null, icon: QrCode },
              {
                id: "info" as AdminTab,
                label: "اطلاعات کافه و نظرات",
                badge:
                  feedbacks.filter((f) => (f.rating === "poor" || f.rating === "okay") && !f.resolved)
                    .length || null,
                icon: MessageSquareHeart,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => {
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className={`relative flex h-11 cursor-pointer items-center justify-center rounded-xl transition-colors duration-200 ${
                  active ? "text-cafe-cta-fg" : "text-cafe-muted hover:text-cafe-fg"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="adminMobileFloatDock"
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                    className="absolute inset-0 -z-10 rounded-xl bg-cafe-cta shadow-sm"
                  />
                )}
                <div className="relative flex items-center justify-center">
                  <Icon className="h-5 w-5 stroke-[2.1]" />
                  {item.badge !== null && item.badge > 0 && (
                    <span className="absolute -top-2 -left-2.5 flex h-4 min-w-4 items-center justify-center rounded-md bg-cafe-accent px-1 text-[9px] font-black tabular-nums text-[#FAF7F2] shadow-2xs dark:text-[#120E0C]">
                      {toPersianDigits(item.badge)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
