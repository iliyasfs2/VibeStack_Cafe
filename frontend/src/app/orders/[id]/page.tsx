"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  ChefHat,
  Clock,
  Coffee,
  CreditCard,
  Frown,
  Meh,
  Smile,
  Sparkles,
  Timer,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { readActiveQrToken } from "@/features/cafe/cart-store";
import { CafeThemeToggle } from "@/features/cafe/components/cafe-theme-toggle";
import type { FeedbackRating, OrderOut, OrderStatus } from "@/features/cafe/types";
import { api, formatPersianError } from "@/shared/lib/api-client";
import { formatTehranTime, formatToman, toPersianDigits } from "@/shared/lib/format";
import { trackEvent } from "@/shared/lib/telemetry";

const LUX_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const STEPS: { key: OrderStatus; label: string; desc: string; icon: typeof Clock }[] = [
  { key: "placed", label: "ثبت شد", desc: "سفارش دریافت شد", icon: Clock },
  {
    key: "preparing",
    label: "در حال آماده‌سازی",
    desc: "باریستا مشغول آماده‌سازی است",
    icon: ChefHat,
  },
  { key: "ready", label: "آماده سرو", desc: "سفارش آماده تحویل سر میز است", icon: Sparkles },
  { key: "delivered", label: "تحویل شد", desc: "نوش جان!", icon: CheckCircle2 },
];

function SteamingCoffeeIcon({ className }: { className?: string }) {
  const wisps = [
    { d: "M6 5.4c-.6-1.1.6-2.2 0-3.5", delay: 0 },
    { d: "M10 5.4c-.6-1.3.6-2.5 0-3.9", delay: 0.35 },
    { d: "M14 5.4c-.6-1.1.6-2.2 0-3.5", delay: 0.7 },
  ];

  return (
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
          animate={{ y: [0.8, -2, 0.8], opacity: [0.35, 1, 0.35] }}
          transition={{ duration: 2.2, delay: wisp.delay, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
      <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
      <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
    </svg>
  );
}

function getBaseName(snapshotName: string): string {
  const idx = snapshotName.indexOf(" (");
  return idx > 0 ? snapshotName.slice(0, idx) : snapshotName;
}

function buildLiveWaitingMessages(order: OrderOut | null): string[] {
  const firstItem = order?.items[0];
  if (!order || !firstItem) {
    return ["باریستا در حال آماده‌سازی سفارش شماست..."];
  }
  const firstName = getBaseName(firstItem.item_name_snapshot);
  const allNames = order.items.map((i) => i.item_name_snapshot).join(" ");
  const hasBakeryOnly = order.items.every((i) =>
    /کیک|کروسان|شیرینی|کوکی|دسر|براونی|تارت|چیزکیک/.test(i.item_name_snapshot),
  );
  const hasCold = /آیس|کلد|سرد|یخ|شیک|اسموتی|لیموناد|موهیتو/.test(allNames);

  if (hasBakeryOnly) {
    return [
      `در حال بشقاب‌چینی و آماده‌سازی ${firstName} تازه شما...`,
      `کنترل نهایی کیفیت قبل از سرو به ${toPersianDigits(order.table_name_snapshot)}...`,
    ];
  }
  if (hasCold) {
    return [
      `ترکیب یخ و عصاره تازه برای ${firstName} خنک شما...`,
      `آماده‌سازی نهایی ${firstName} برای سرو سر میز...`,
    ];
  }
  return [
    `آسیاب تازه و عصاره‌گیری برای ${firstName} شما...`,
    `فوم‌گیری و آماده‌سازی نهایی ${firstName} توسط باریستا...`,
  ];
}

function formatEstimatedArrivalTime(createdAtIso: string, prepMinutes: number): string | null {
  const created = new Date(createdAtIso);
  if (Number.isNaN(created.getTime())) {
    return null;
  }
  const target = new Date(created.getTime() + prepMinutes * 60_000);
  return formatTehranTime(target.toISOString());
}

function OrderTrackingContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const orderId = params.id;

  const [order, setOrder] = useState<OrderOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backMenuHref, setBackMenuHref] = useState("/menu");
  const [msgTick, setMsgTick] = useState(0);

  const [selectedRating, setSelectedRating] = useState<FeedbackRating | null>(null);
  const [feedbackComment, setFeedbackComment] = useState("");
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);

  useEffect(() => {
    const token = readActiveQrToken();
    if (token) {
      setBackMenuHref(`/t/${token}`);
    }
  }, []);

  const fetchOrder = useCallback(async () => {
    try {
      const data = await api.get<OrderOut>(`/api/v1/cafe/orders/${orderId}`);
      setOrder(data);
    } catch (err) {
      setError(formatPersianError(err, "دریافت وضعیت سفارش انجام نشد؛ اتصال اینترنت را بررسی کنید."));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  const handleVerifyPayment = useCallback(
    async (authority: string, statusStr = "OK") => {
      setVerifying(true);
      setError(null);
      try {
        const updated = await api.post<OrderOut>(
          `/api/v1/cafe/orders/${orderId}/verify-payment`,
          { authority, status: statusStr },
        );
        setOrder(updated);
        if (updated.payment_status === "paid") {
          trackEvent("payment_completed", {
            method: "online",
            total_toman: updated.total_toman,
          });
        }
      } catch (err) {
        setError(formatPersianError(err, "تایید تراکنش انجام نشد؛ لطفاً دوباره تلاش کنید."));
      } finally {
        setVerifying(false);
      }
    },
    [orderId],
  );

  useEffect(() => {
    const authority = searchParams.get("Authority");
    const statusParam = searchParams.get("Status");
    if (authority && statusParam) {
      void handleVerifyPayment(authority, statusParam);
    } else {
      void fetchOrder();
    }
  }, [searchParams, fetchOrder, handleVerifyPayment]);

  useEffect(() => {
    if (!order || order.status === "delivered" || order.status === "cancelled") {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchOrder();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [order, fetchOrder]);

  useEffect(() => {
    if (!order || order.status !== "preparing") {
      return;
    }
    const rotateTimer = window.setInterval(() => {
      setMsgTick((t) => t + 1);
    }, 4500);
    return () => window.clearInterval(rotateTimer);
  }, [order]);

  const submitFeedback = async (rating: FeedbackRating, commentText?: string) => {
    setSendingFeedback(true);
    try {
      await api.post(`/api/v1/cafe/orders/${orderId}/feedback`, {
        rating,
        comment: commentText?.trim() || undefined,
      });
      setFeedbackSent(true);
    } catch (err) {
      setError(formatPersianError(err, "ثبت نظر انجام نشد؛ لطفاً دوباره تلاش کنید."));
    } finally {
      setSendingFeedback(false);
    }
  };

  const handleRatingClick = (rating: FeedbackRating) => {
    setSelectedRating(rating);
    if (rating === "great") {
      void submitFeedback("great");
    }
  };

  const liveMessages = useMemo(() => buildLiveWaitingMessages(order), [order]);
  const activeLiveMessage = liveMessages[msgTick % liveMessages.length] ?? "";
  const currentStepIdx = order ? STEPS.findIndex((s) => s.key === order.status) : 0;
  const progressPercent =
    order?.status === "delivered"
      ? 100
      : order?.status === "ready"
        ? 85
        : order?.status === "preparing"
          ? 52
          : 22;

  const arrivalTime =
    order?.estimated_prep_minutes && order.created_at
      ? formatEstimatedArrivalTime(order.created_at, order.estimated_prep_minutes)
      : null;

  const isMockPending = Boolean(
    order &&
      order.payment_method === "online" &&
      order.payment_status === "pending" &&
      order.payment_authority?.startsWith("MOCK-"),
  );

  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 py-7 text-cafe-fg transition-colors duration-300 lg:px-8 lg:py-10 dark:bg-[#14110F]">
      <div className="mx-auto max-w-lg space-y-5 lg:max-w-2xl">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={backMenuHref}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cafe-border bg-white px-3.5 py-2 text-xs font-extrabold text-cafe-fg transition hover:border-[#4E633A] lg:px-4 lg:py-2.5 lg:text-sm dark:bg-[#1C1714]"
          >
            <ArrowRight className="h-4 w-4 text-[#4E633A] dark:text-[#A3C277]" />
            <span>بازگشت به منو</span>
          </Link>
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold text-cafe-muted lg:text-sm">وضعیت سفارش</span>
            <CafeThemeToggle className="bg-white dark:bg-[#1C1714]" />
          </div>
        </div>

        {loading ? (
          <div className="h-72 animate-pulse rounded-3xl border border-cafe-border bg-white/85 dark:bg-[#1C1714]/85" />
        ) : !order ? (
          <div className="rounded-3xl border border-rose-300/60 bg-white/85 p-10 text-center dark:bg-[#1C1714]/85">
            <p className="text-base font-black text-rose-700 dark:text-rose-300">
              {error || "سفارش پیدا نشد"}
            </p>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4 lg:space-y-5"
          >
            {/* LIVE BARISTA HERO CARD (With Special Celebration Mode on "ready") */}
            {order.status !== "cancelled" && (
              <motion.div
                layout
                className={`relative overflow-hidden rounded-3xl border p-5 shadow-[0_14px_34px_rgba(28,20,17,0.06)] sm:p-6 lg:p-7 ${
                  order.status === "ready"
                    ? "border-[#4E633A] bg-[#4E633A] text-[#FAF7F2] dark:border-[#6A843F] dark:bg-[#6A843F] dark:text-[#120E0C]"
                    : "border-cafe-border/80 bg-white/90 text-cafe-fg dark:bg-[#1C1714]/90"
                }`}
              >
                <div className="flex items-center gap-3.5 sm:gap-4">
                  <div
                    className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl lg:h-15 lg:w-15 ${
                      order.status === "ready"
                        ? "bg-[#FAF7F2]/20 text-[#FAF7F2] dark:bg-[#120E0C]/15 dark:text-[#120E0C]"
                        : "bg-[#4E633A]/12 text-[#4E633A] dark:bg-[#6A843F]/20 dark:text-[#A3C277]"
                    }`}
                  >
                    {order.status === "ready" ? (
                      <motion.div
                        animate={{ rotate: [0, -10, 10, 0], scale: [1, 1.12, 1] }}
                        transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                      >
                        <Sparkles className="h-6 w-6 lg:h-7 lg:w-7" />
                      </motion.div>
                    ) : order.status === "delivered" ? (
                      <motion.div
                        animate={{ scale: [1, 1.1, 1] }}
                        transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                      >
                        <CheckCircle2 className="h-6 w-6 lg:h-7 lg:w-7" />
                      </motion.div>
                    ) : (
                      <SteamingCoffeeIcon className="h-6 w-6 lg:h-7 lg:w-7" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-base font-black sm:text-lg lg:text-xl">
                      {order.status === "placed" && "سفارش به پیشخوان باریستا رسید"}
                      {order.status === "preparing" && "باریستا مشغول آماده‌سازی است"}
                      {order.status === "ready" &&
                        `سفارش ${toPersianDigits(order.table_name_snapshot)} آماده است!`}
                      {order.status === "delivered" && "سفارش تحویل داده شد · نوش جان!"}
                    </p>

                    <div className="mt-1 min-h-[20px] overflow-hidden">
                      <AnimatePresence mode="wait">
                        <motion.p
                          key={`${order.status}-${order.status === "preparing" ? msgTick % liveMessages.length : 0}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.24, ease: LUX_EASE }}
                          className={`text-xs font-bold sm:text-sm lg:text-base ${
                            order.status === "ready"
                              ? "text-[#FAF7F2]/90 dark:text-[#120E0C]/85"
                              : "text-cafe-muted"
                          }`}
                        >
                          {order.status === "placed" &&
                            "تا لحظاتی دیگر آماده‌سازی نوشیدنی و خوراکی شما شروع می‌شود"}
                          {order.status === "preparing" && activeLiveMessage}
                          {order.status === "ready" &&
                            "همین الان به سمت میز شما می‌آید؛ آماده باشید!"}
                          {order.status === "delivered" &&
                            "امیدواریم از طعم و فضای کافه لذت برده باشید"}
                        </motion.p>
                      </AnimatePresence>
                    </div>
                  </div>
                </div>

                {/* Continuous Animated Sage Progress Bar */}
                <div
                  className={`mt-4 h-2 w-full overflow-hidden rounded-lg ${
                    order.status === "ready"
                      ? "bg-[#FAF7F2]/25 dark:bg-[#120E0C]/20"
                      : "bg-cafe-well"
                  }`}
                >
                  <motion.div
                    initial={{ width: "8%" }}
                    animate={{ width: `${progressPercent}%` }}
                    transition={{ duration: 0.65, ease: LUX_EASE }}
                    className={`h-full rounded-lg ${
                      order.status === "ready"
                        ? "bg-[#FAF7F2] dark:bg-[#120E0C]"
                        : "bg-[#4E633A] dark:bg-[#8FB063]"
                    }`}
                  />
                </div>
              </motion.div>
            )}

            {/* Live Estimated Serving Time Card */}
            {order.estimated_prep_minutes &&
              (order.status === "placed" || order.status === "preparing") && (
                <div className="relative overflow-hidden rounded-2xl border border-[#4E633A]/25 bg-[#4E633A]/[0.07] px-4 py-3.5 text-xs sm:px-5 lg:py-4 lg:text-sm dark:border-[#6A843F]/35 dark:bg-[#6A843F]/14">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-extrabold text-[#4E633A] dark:text-[#A3C277]">
                      <motion.span
                        animate={{ rotate: [0, -10, 10, 0] }}
                        transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                        className="inline-flex"
                      >
                        <Timer className="h-4 w-4 lg:h-5 lg:w-5" />
                      </motion.span>
                      <span>زمان تقریبی سرو سر میز</span>
                    </span>
                    <div className="flex items-center gap-2 font-black text-cafe-fg">
                      <span>حدود {toPersianDigits(order.estimated_prep_minutes)} دقیقه</span>
                      {arrivalTime && (
                        <span className="rounded-lg bg-white/80 px-2 py-0.5 text-[11px] font-extrabold text-[#4E633A] dark:bg-[#1C1714] dark:text-[#A3C277]">
                          ساعت {arrivalTime}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

            {isMockPending && order.payment_authority && (
              <div className="rounded-3xl border border-[#4E633A]/35 bg-white/90 p-5 lg:p-6 dark:bg-[#1C1714]/90">
                <div className="flex items-center gap-2 text-[#4E633A] dark:text-[#A3C277]">
                  <CreditCard className="h-5 w-5" />
                  <h2 className="text-sm font-black lg:text-base">درگاه پرداخت آنلاین (تست)</h2>
                </div>
                <p className="mt-1.5 text-xs font-semibold text-cafe-fg lg:text-sm">
                  مبلغ: <strong>{formatToman(order.total_toman)}</strong>
                </p>
                <div className="mt-3.5 flex gap-2.5">
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => handleVerifyPayment(order.payment_authority!, "OK")}
                    className="flex-1 cursor-pointer rounded-xl bg-[#4E633A] py-2.5 text-xs font-black text-[#FAF7F2] transition hover:opacity-92 disabled:opacity-50 lg:py-3 lg:text-sm dark:bg-[#6A843F] dark:text-[#120E0C]"
                  >
                    {verifying ? "..." : "تایید پرداخت موفق"}
                  </button>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => handleVerifyPayment(order.payment_authority!, "NOK")}
                    className="cursor-pointer rounded-xl border border-rose-300 bg-cafe-well px-4 py-2.5 text-xs font-extrabold text-rose-700 lg:text-sm dark:border-rose-800 dark:text-rose-300"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-3xl border border-cafe-border/80 bg-white/90 p-6 shadow-[0_8px_30px_rgba(28,20,17,0.04)] lg:p-7 dark:bg-[#1C1714]/90 dark:shadow-[0_14px_32px_rgba(0,0,0,0.38)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-cafe-border pb-4">
                <div>
                  <span className="text-xs font-extrabold text-cafe-muted lg:text-sm">
                    {toPersianDigits(order.table_name_snapshot)} · ساعت{" "}
                    {formatTehranTime(order.created_at)}
                  </span>
                  <h1
                    dir="ltr"
                    className="mt-0.5 text-right text-lg font-black text-cafe-fg lg:text-xl"
                  >
                    {order.order_number}
                  </h1>
                </div>

                <span
                  className={`rounded-xl px-3 py-1.5 text-xs font-black lg:text-sm ${
                    order.payment_status === "paid"
                      ? "bg-[#4E633A]/15 text-[#4E633A] dark:bg-[#6A843F]/22 dark:text-[#A3C277]"
                      : order.payment_status === "failed"
                        ? "bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
                        : "bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
                  }`}
                >
                  {order.payment_status === "paid"
                    ? "تسویه شده"
                    : order.payment_method === "pay_at_table"
                      ? "پرداخت سر میز"
                      : order.payment_status === "failed"
                        ? "ناموفق"
                        : "منتظر پرداخت"}
                </span>
              </div>

              {order.status === "cancelled" ? (
                <div className="mt-5 flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
                  <XCircle className="h-6 w-6 shrink-0 text-rose-600 dark:text-rose-400" />
                  <p className="text-sm font-black">این سفارش لغو شده است</p>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  {STEPS.map((step, index) => {
                    const Icon = step.icon;
                    const done = index <= currentStepIdx;
                    const isCurrent = index === currentStepIdx;
                    const stepAnim = !isCurrent
                      ? undefined
                      : step.key === "preparing"
                        ? { y: [0, -2.5, 0], rotate: [-4, 4, -4] }
                        : step.key === "ready"
                          ? { scale: [1, 1.18, 1], rotate: [0, 10, -10, 0] }
                          : step.key === "delivered"
                            ? { scale: [1, 1.12, 1] }
                            : { rotate: [-6, 6, -6] };
                    return (
                      <div key={step.key} className="flex items-start gap-3.5">
                        <div className="relative">
                          {isCurrent && (
                            <motion.span
                              aria-hidden="true"
                              animate={{ scale: [1, 1.24, 1], opacity: [0.45, 0, 0.45] }}
                              transition={{ duration: 2.1, repeat: Infinity, ease: "easeInOut" }}
                              className="absolute inset-0 rounded-2xl bg-[#4E633A]/35 dark:bg-[#8FB063]/35"
                            />
                          )}
                          <div
                            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition lg:h-11 lg:w-11 ${
                              done
                                ? "bg-[#4E633A] text-[#FAF7F2] dark:bg-[#6A843F] dark:text-[#120E0C]"
                                : "border border-cafe-border bg-cafe-well text-cafe-muted"
                            } ${isCurrent ? "ring-4 ring-[#4E633A]/25 dark:ring-[#8FB063]/30" : ""}`}
                          >
                            <motion.div
                              animate={stepAnim}
                              transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                              className="inline-flex"
                            >
                              <Icon className="h-4 w-4 lg:h-5 lg:w-5" />
                            </motion.div>
                          </div>
                        </div>
                        <div className="pt-0.5">
                          <p
                            className={`text-sm font-black lg:text-base ${
                              done ? "text-cafe-fg" : "text-cafe-muted"
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="text-xs font-medium text-cafe-muted lg:text-sm">
                            {isCurrent && step.key === "preparing" ? activeLiveMessage : step.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {order.status === "delivered" && !order.has_feedback && (
              <div className="rounded-3xl border border-cafe-border/80 bg-white/90 p-5 lg:p-6 dark:bg-[#1C1714]/90">
                {feedbackSent ? (
                  <p className="text-center text-xs font-black text-[#4E633A] lg:text-sm dark:text-[#A3C277]">
                    ممنون از نظر شما! پیامتان مستقیم برای مدیریت کافه ثبت شد.
                  </p>
                ) : (
                  <>
                    <p className="text-center text-sm font-black text-cafe-fg lg:text-base">
                      کیفیت سفارش چطور بود؟
                    </p>
                    <p className="mt-0.5 text-center text-[11px] font-medium text-cafe-muted lg:text-xs">
                      نظر شما خصوصی فقط به مدیریت کافه ارسال می‌شود
                    </p>
                    <div className="mt-3.5 grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: "great", label: "عالی", icon: Smile },
                          { key: "okay", label: "معمولی", icon: Meh },
                          { key: "poor", label: "ضعیف", icon: Frown },
                        ] as const
                      ).map((opt) => {
                        const RIcon = opt.icon;
                        const active = selectedRating === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            disabled={sendingFeedback}
                            onClick={() => handleRatingClick(opt.key)}
                            className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border py-3 text-xs font-black transition lg:text-sm ${
                              active
                                ? "border-[#4E633A] bg-[#4E633A]/10 text-[#4E633A] dark:border-[#8FB063] dark:text-[#A3C277]"
                                : "border-cafe-border bg-cafe-well text-cafe-muted hover:border-[#4E633A]"
                            }`}
                          >
                            <RIcon className="h-5 w-5" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {selectedRating && selectedRating !== "great" && (
                      <div className="mt-3 flex gap-2">
                        <input
                          type="text"
                          value={feedbackComment}
                          onChange={(e) => setFeedbackComment(e.target.value)}
                          placeholder="چه موردی نیاز به بهبود داشت؟"
                          className="flex-1 rounded-xl border border-cafe-border bg-cafe-well px-3 py-2 text-xs font-bold text-cafe-fg outline-none focus:border-[#4E633A]"
                        />
                        <button
                          type="button"
                          disabled={sendingFeedback}
                          onClick={() => void submitFeedback(selectedRating, feedbackComment)}
                          className="cursor-pointer rounded-xl bg-[#4E633A] px-4 py-2 text-xs font-black text-[#FAF7F2] dark:bg-[#6A843F] dark:text-[#120E0C]"
                        >
                          ثبت
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="rounded-3xl border border-cafe-border/80 bg-white/90 p-5 lg:p-6 dark:bg-[#1C1714]/90">
              <div className="mb-2.5 flex items-center gap-2 text-sm font-black text-cafe-fg lg:text-base">
                <Coffee className="h-4 w-4 text-[#4E633A] lg:h-5 lg:w-5 dark:text-[#A3C277]" />
                <span>اقلام سفارش</span>
              </div>
              <div className="divide-y divide-cafe-border/70 text-xs lg:text-sm">
                {order.items.map((line) => (
                  <div key={line.id} className="flex items-center justify-between py-2.5">
                    <span className="font-extrabold text-cafe-fg">
                      {toPersianDigits(line.quantity)}× {line.item_name_snapshot}
                    </span>
                    <span className="font-bold text-cafe-muted">
                      {formatToman(line.line_total_toman)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-1 border-t border-cafe-border pt-3 text-xs lg:text-sm">
                {order.discount_toman > 0 && (
                  <div className="flex justify-between font-extrabold text-[#4E633A] dark:text-[#A3C277]">
                    <span>کسر تخفیف / هدیه</span>
                    <span>- {formatToman(order.discount_toman)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black text-cafe-fg lg:text-base">
                  <span>جمع کل</span>
                  <span>{formatToman(order.total_toman)}</span>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}

export default function OrderTrackingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF9F6] px-4 py-7 dark:bg-[#14110F]">
          <div className="mx-auto h-72 max-w-lg animate-pulse rounded-3xl border border-cafe-border bg-white/85 dark:bg-[#1C1714]/85" />
        </div>
      }
    >
      <OrderTrackingContent />
    </Suspense>
  );
}
