import { toPersianDigits } from "@/shared/lib/format";
import type { ApiErrorResponse } from "@/shared/types/api";

const API_PROXY_PREFIX = "/api/proxy";
const SKIP_REFRESH_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
]);

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

const KNOWN_ENGLISH_ERROR_MAP: Record<string, string> = {
  "Invalid credentials": "رمز ورود اشتباه است؛ لطفاً دوباره بررسی کنید.",
  "Account is inactive": "این حساب کاربری غیرفعال است.",
  "Missing authentication token": "برای انجام این کار ابتدا وارد پنل مدیریت شوید.",
  "Authentication required": "برای انجام این کار ابتدا وارد حساب خود شوید.",
  "Token has been revoked": "نشست کاربری منقضی شده است؛ لطفاً دوباره وارد شوید.",
  "Refresh token has been revoked": "نشست کاربری منقضی شده است؛ لطفاً دوباره وارد شوید.",
  "Invalid token subject": "نشست کاربری معتبر نیست؛ لطفاً دوباره وارد شوید.",
  "Invalid token": "نشست کاربری معتبر نیست؛ لطفاً دوباره وارد شوید.",
  "Token has expired": "نشست کاربری منقضی شده است؛ لطفاً دوباره وارد شوید.",
  "Insufficient permissions": "این بخش فقط با حساب مدیر اصلی کافه قابل دسترسی است.",
  "Permission denied": "شما دسترسی لازم برای انجام این عملیات را ندارید.",
  "User not found": "حساب کاربری پیدا نشد.",
  "Email is already registered": "این ایمیل قبلاً ثبت شده است.",
  "Phone is already registered": "این شماره موبایل قبلاً ثبت شده است.",
  "Current password is incorrect": "رمز عبور فعلی نادرست است.",
  "Cannot deactivate your own account": "امکان غیرفعال کردن حساب خودتان وجود ندارد.",
  "Cannot change your own role": "امکان تغییر نقش حساب خودتان وجود ندارد.",
  "Category slug already exists": "دسته‌بندی با این نام از قبل ثبت شده است.",
  "Category not found": "دسته‌بندی مورد نظر پیدا نشد.",
  "Target category not found": "دسته‌بندی انتخاب‌شده در منو پیدا نشد.",
  "Menu item not found": "آیتم مورد نظر در منو پیدا نشد.",
  "Active table not found for this QR code": "بارکد میز معتبر نیست یا این میز غیرفعال شده است.",
  "Table code already exists": "این شماره یا کد میز قبلاً ثبت شده است.",
  "Table not found": "میز مورد نظر پیدا نشد.",
  "Percent discount cannot exceed 100": "درصد تخفیف نمی‌تواند بیشتر از 100 باشد.",
  "Discount code already exists": "این کد تخفیف از قبل وجود دارد.",
  "Discount code not found": "کد تخفیف مورد نظر پیدا نشد.",
  "File exceeds maximum allowed size": "حجم تصویر انتخاب‌شده بیشتر از حد مجاز است.",
  "Media file not found": "فایل تصویر پیدا نشد.",
  "Uploaded file is empty": "فایل انتخاب‌شده خالی است.",
  "Only JPEG, PNG, and WebP images are supported":
    "فقط فرمت‌های تصویر JPG، PNG و WebP پشتیبانی می‌شوند.",
  "Invalid image file": "فایل انتخاب‌شده یک تصویر معتبر نیست.",
  "Corrupted image file": "فایل تصویر آسیب دیده است؛ لطفاً تصویر دیگری انتخاب کنید.",
  "Failed to initiate payment": "خطا در اتصال به درگاه پرداخت؛ لطفاً دوباره تلاش کنید.",
  "Payment transaction not found": "تراکنش پرداخت پیدا نشد.",
  "Payment canceled by user": "پرداخت توسط کاربر لغو شد.",
  "Too many requests": "تعداد درخواست‌ها زیاد است؛ لطفاً چند ثانیه صبر کرده و دوباره تلاش کنید.",
  "An unexpected error occurred": "خطای غیرمنتظره‌ای در سرور رخ داد. لطفاً دوباره تلاش کنید.",
  "Invalid request data": "اطلاعات واردشده معتبر نیست؛ لطفاً فیلدهای فرم را بررسی کنید.",
};

const VALIDATION_FIELD_HINTS: Record<string, string> = {
  opening_time: "فرمت ساعت شروع معتبر نیست (مثال صحیح: 08:00).",
  closing_time: "فرمت ساعت پایان معتبر نیست (مثال صحیح: 23:30).",
  customer_phone: "شماره موبایل معتبر 11 رقمی با 09 وارد کنید.",
  phone: "شماره تماس واردشده معتبر نیست.",
  customer_name: "لطفاً نام و نام خانوادگی خود را وارد کنید.",
  name: "لطفاً نام معتبر وارد کنید.",
  title: "لطفاً عنوان را وارد کنید.",
  price_toman: "قیمت واردشده معتبر نیست.",
  code: "کد واردشده معتبر نیست (از حروف و اعداد انگلیسی استفاده کنید).",
  value: "مقدار واردشده معتبر نیست.",
  password: "رمز ورود واردشده معتبر نیست.",
  map_url: "لینک نقشه واردشده معتبر نیست (با https:// شروع شود).",
};

function httpStatusFallbackPersian(status: number): string {
  if (status === 0) {
    return "ارتباط با اینترنت یا سرور قطع شده است. لطفاً اتصال خود را بررسی کرده و دوباره تلاش کنید.";
  }
  if (status === 400 || status === 422) {
    return "اطلاعات واردشده معتبر نیست؛ لطفاً مقادیر فرم را بررسی کنید.";
  }
  if (status === 401) {
    return "نشست کاربری منقضی شده است؛ لطفاً دوباره وارد شوید.";
  }
  if (status === 403) {
    return "شما مجوز انجام این عملیات را ندارید.";
  }
  if (status === 404) {
    return "اطلاعات مورد نظر پیدا نشد.";
  }
  if (status === 409) {
    return "این مورد از قبل ثبت شده است.";
  }
  if (status === 413) {
    return "حجم فایل انتخاب‌شده بیش از حد مجاز است.";
  }
  if (status === 429) {
    return "تعداد درخواست‌ها زیاد است؛ لطفاً چند ثانیه صبر کرده و دوباره تلاش کنید.";
  }
  if (status === 502 || status === 503 || status === 504) {
    return "ارتباط با سرور کافه موقتاً برقرار نشد. لطفاً چند لحظه دیگر دوباره تلاش کنید.";
  }
  if (status >= 500) {
    return "خطای داخلی در سرور رخ داد. لطفاً دوباره تلاش کنید.";
  }
  return "خطا در برقراری ارتباط با سرور. لطفاً دوباره تلاش کنید.";
}

function extractValidationFieldMessage(details: unknown): string | null {
  if (!Array.isArray(details) || details.length === 0) {
    return null;
  }
  const first = details[0] as { loc?: unknown[]; msg?: string } | undefined;
  if (first && Array.isArray(first.loc)) {
    for (let i = first.loc.length - 1; i >= 0; i -= 1) {
      const key = String(first.loc[i]);
      if (VALIDATION_FIELD_HINTS[key]) {
        return VALIDATION_FIELD_HINTS[key]!;
      }
    }
  }
  return null;
}

/**
 * Converts any network, proxy, validation, HTTP, or runtime error into a clear, natural Persian message.
 */
export function formatPersianError(
  error: unknown,
  fallback = "خطایی رخ داد. لطفاً دوباره تلاش کنید.",
): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "اتصال اینترنت شما قطع است. لطفاً اینترنت دستگاه خود را بررسی کنید.";
  }

  if (isApiError(error)) {
    if (error.code === "NETWORK_ERROR" || error.code === "BACKEND_UNAVAILABLE") {
      return toPersianDigits(error.message);
    }
    if (error.code === "VALIDATION_ERROR") {
      const fieldMsg = extractValidationFieldMessage(error.details);
      if (fieldMsg) {
        return fieldMsg;
      }
    }
    const trimmed = (error.message || "").trim();
    if (KNOWN_ENGLISH_ERROR_MAP[trimmed]) {
      return KNOWN_ENGLISH_ERROR_MAP[trimmed]!;
    }
    if (/[\u0600-\u06FF]/.test(trimmed)) {
      return toPersianDigits(trimmed);
    }
    return httpStatusFallbackPersian(error.status) || fallback;
  }

  if (error instanceof Error) {
    const raw = (error.message || "").trim();
    if (
      error.name === "AbortError" ||
      /aborted|timeout|timed out/i.test(raw)
    ) {
      return "پاسخگویی سرور بیش از حد طول کشید. لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.";
    }
    if (
      /failed to fetch|networkerror|load failed|fetch failed|network request failed|econnrefused/i.test(
        raw,
      )
    ) {
      return "ارتباط با اینترنت یا سرور قطع شده است. لطفاً اتصال خود را بررسی کرده و دوباره تلاش کنید.";
    }
    if (KNOWN_ENGLISH_ERROR_MAP[raw]) {
      return KNOWN_ENGLISH_ERROR_MAP[raw]!;
    }
    if (/[\u0600-\u06FF]/.test(raw)) {
      return toPersianDigits(raw);
    }
  }

  return fallback;
}

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  params?: QueryParams;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipAuthRefresh?: boolean;
}

let refreshInFlight: Promise<boolean> | null = null;

function buildUrl(path: string, params?: QueryParams): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const fullPath = `${API_PROXY_PREFIX}${normalizedPath}`;
  if (!params) {
    return fullPath;
  }

  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `${fullPath}?${query}` : fullPath;
}

async function parseApiError(response: Response): Promise<ApiError> {
  try {
    const data = (await response.json()) as Partial<ApiErrorResponse>;
    if (data.error) {
      return new ApiError(
        response.status,
        data.error.code,
        data.error.message,
        data.error.details,
      );
    }
  } catch {
    return new ApiError(
      response.status,
      "HTTP_ERROR",
      httpStatusFallbackPersian(response.status),
    );
  }
  return new ApiError(
    response.status,
    "HTTP_ERROR",
    httpStatusFallbackPersian(response.status),
  );
}

async function tryRefreshToken(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${API_PROXY_PREFIX}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, params, headers = {}, signal, skipAuthRefresh = false } = options;
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const requestHeaders: Record<string, string> = { ...headers };
  let serializedBody: BodyInit | undefined;

  if (isFormData) {
    serializedBody = body;
  } else if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(body);
  }

  const url = buildUrl(path, params);
  const execute = async (): Promise<Response> => {
    try {
      return await fetch(url, {
        method,
        headers: requestHeaders,
        body: serializedBody,
        credentials: "include",
        signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ApiError(
          0,
          "REQUEST_ABORTED",
          "پاسخگویی سرور طول کشید. لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.",
        );
      }
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "اتصال اینترنت شما قطع است. لطفاً اینترنت دستگاه خود را بررسی کنید."
          : "ارتباط با اینترنت یا سرور کافه قطع شده است. لطفاً اتصال خود را بررسی کرده و دوباره تلاش کنید.",
      );
    }
  };

  let response = await execute();

  if (
    response.status === 401 &&
    !skipAuthRefresh &&
    !SKIP_REFRESH_PATHS.has(path)
  ) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      response = await execute();
    }
  }

  if (!response.ok) {
    throw await parseApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "پاسخ دریافتی از سرور معتبر نبود. لطفاً دوباره تلاش کنید.",
    );
  }
}

export const api = {
  get: <T>(path: string, params?: QueryParams, signal?: AbortSignal): Promise<T> =>
    apiRequest<T>(path, { method: "GET", params, signal }),

  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">): Promise<T> =>
    apiRequest<T>(path, { ...options, method: "POST", body }),

  put: <T>(path: string, body?: unknown): Promise<T> =>
    apiRequest<T>(path, { method: "PUT", body }),

  patch: <T>(path: string, body?: unknown): Promise<T> =>
    apiRequest<T>(path, { method: "PATCH", body }),

  delete: <T = void>(path: string): Promise<T> =>
    apiRequest<T>(path, { method: "DELETE" }),

  upload: <T>(path: string, formData: FormData): Promise<T> =>
    apiRequest<T>(path, { method: "POST", body: formData }),
};
