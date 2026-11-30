import { beforeEach, describe, expect, it } from "vitest";

import { useCafeCartStore } from "@/features/cafe/cart-store";
import type { MenuItemOut } from "@/features/cafe/types";
import {
  buildNavigationLinks,
  formatToman,
  resolveMediaUrl,
  toPersianDigits,
} from "@/shared/lib/format";

const sampleItem: MenuItemOut = {
  id: "11111111-1111-1111-1111-111111111111",
  category_id: "22222222-2222-2222-2222-222222222222",
  name: "لاته تخصصی",
  description: "اسپرسو دبل",
  price_toman: 95000,
  image_url: "/uploads/2026/11/latte.webp",
  badge: "پیشنهاد باریستا",
  is_featured: true,
  is_available: true,
  is_active: true,
  sort_order: 1,
  created_at: "2026-11-24T12:00:00Z",
};

describe("cafe formatters and cart store", () => {
  beforeEach(() => {
    useCafeCartStore.getState().clear();
  });

  it("formats English digits, Toman prices, and proxied WebP URLs", () => {
    expect(toPersianDigits(1405)).toBe("1405");
    expect(toPersianDigits("میز ۳")).toBe("میز 3");
    expect(formatToman(95000)).toBe("95,000 تومان");
    expect(resolveMediaUrl("/uploads/2026/11/a.webp")).toBe("/api/proxy/uploads/2026/11/a.webp");
  });

  it("builds Neshan, Balad, and Google Maps deep links from coordinates", () => {
    const links = buildNavigationLinks("35.7575", "51.4100", "https://maps.google.com/?q=35.7575,51.4100");
    expect(links.neshanUrl).toBe("https://nshn.ir/?lat=35.7575&lng=51.4100");
    expect(links.baladUrl).toBe("https://balad.ir/location?latitude=35.7575&longitude=51.4100&zoom=16");
    expect(links.googleMapsUrl).toBe("https://maps.google.com/?q=35.7575,51.4100");
  });

  it("increments, decrements, and removes cart items cleanly", () => {
    useCafeCartStore.getState().increment(sampleItem);
    useCafeCartStore.getState().increment(sampleItem);
    expect(useCafeCartStore.getState().lines[sampleItem.id]?.quantity).toBe(2);

    useCafeCartStore.getState().decrement(sampleItem.id);
    expect(useCafeCartStore.getState().lines[sampleItem.id]?.quantity).toBe(1);

    useCafeCartStore.getState().decrement(sampleItem.id);
    expect(useCafeCartStore.getState().lines[sampleItem.id]).toBeUndefined();
  });
});
