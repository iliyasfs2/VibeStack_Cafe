const PERSIAN_TO_LATIN: Record<string, string> = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

/** Normalize any digits to English (Latin) numerals while preserving Persian text. */
export function toPersianDigits(value: string | number): string {
  return String(value).replace(/[۰-۹٠-٩]/g, (d) => PERSIAN_TO_LATIN[d] ?? d);
}

export function formatToman(amount: number): string {
  const formatted = Math.max(0, Math.round(amount)).toLocaleString("en-US");
  return `${formatted} تومان`;
}

export function formatNumberFa(amount: number): string {
  return Math.round(amount).toLocaleString("en-US");
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/api/proxy/")) {
    return url;
  }
  if (url.startsWith("/uploads/")) {
    return `/api/proxy${url}`;
  }
  return url;
}

export function formatTehranTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export interface CafeNavigationLinks {
  googleMapsUrl: string | null;
  neshanUrl: string | null;
  baladUrl: string | null;
}

export function buildNavigationLinks(
  latitude?: string | number | null,
  longitude?: string | number | null,
  mapUrl?: string | null,
): CafeNavigationLinks {
  let lat = latitude !== undefined && latitude !== null ? String(latitude).trim() : "";
  let lng = longitude !== undefined && longitude !== null ? String(longitude).trim() : "";

  if ((!lat || !lng) && mapUrl) {
    const pinMatch = mapUrl.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
    const atMatch = mapUrl.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
    const pairMatch = mapUrl.match(/(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
    const match = pinMatch ?? atMatch ?? pairMatch;
    if (match?.[1] && match[2]) {
      lat = match[1];
      lng = match[2];
    }
  }

  const validCoords =
    lat !== "" &&
    lng !== "" &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng));

  const googleMapsUrl =
    mapUrl?.trim() ||
    (validCoords ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : null);

  return {
    googleMapsUrl,
    neshanUrl: validCoords ? `https://nshn.ir/?lat=${lat}&lng=${lng}` : null,
    baladUrl: validCoords
      ? `https://balad.ir/location?latitude=${lat}&longitude=${lng}&zoom=16`
      : null,
  };
}
