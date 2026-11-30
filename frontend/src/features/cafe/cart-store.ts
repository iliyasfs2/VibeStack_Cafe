"use client";

import { create } from "zustand";

import type { MenuItemOut } from "@/features/cafe/types";
import { toPersianDigits } from "@/shared/lib/format";

export interface CartEntry {
  lineKey: string;
  item: MenuItemOut;
  quantity: number;
  notes?: string;
}

export interface SavedOrderLine {
  menuItemId: string;
  name: string;
  quantity: number;
  notes?: string;
}

export interface SavedGuestOrder {
  orderId: string;
  orderNumber: string;
  reorderToken: string;
  summaryText: string;
  items?: SavedOrderLine[];
}

const LAST_ORDER_STORAGE_KEY = "vs_cafe_last_order";
const ACTIVE_QR_STORAGE_KEY = "vs_cafe_qr_token";
export const WISHLIST_STORAGE_KEY = "vs_cafe_wishlist";

export function readSavedWishlist(): string[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return Array.from(new Set(parsed.filter((x): x is string => typeof x === "string" && x.length > 0)));
    }
    return [];
  } catch {
    return [];
  }
}

export function saveWishlist(ids: string[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildCartLineKey(itemId: string, notes?: string): string {
  const clean = (notes ?? "").trim();
  return clean ? `${itemId}::${clean}` : itemId;
}

export function readSavedLastOrder(): SavedGuestOrder | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(LAST_ORDER_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<SavedGuestOrder>;
    if (parsed.orderId && parsed.reorderToken && parsed.orderNumber) {
      return {
        orderId: parsed.orderId,
        orderNumber: toPersianDigits(parsed.orderNumber),
        reorderToken: parsed.reorderToken,
        summaryText: toPersianDigits(parsed.summaryText ?? ""),
        items: Array.isArray(parsed.items)
          ? parsed.items.map((it) => ({
              ...it,
              name: toPersianDigits(it.name ?? ""),
              notes: it.notes ? toPersianDigits(it.notes) : undefined,
            }))
          : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastOrder(entry: SavedGuestOrder): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(LAST_ORDER_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveActiveQrToken(token: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(ACTIVE_QR_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

export function readActiveQrToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage.getItem(ACTIVE_QR_STORAGE_KEY);
  } catch {
    return null;
  }
}

interface CafeCartState {
  lines: Record<string, CartEntry>;
  increment: (item: MenuItemOut, notes?: string) => void;
  incrementLine: (lineKey: string) => void;
  decrementLine: (lineKey: string) => void;
  decrement: (itemId: string) => void;
  replaceCart: (entries: CartEntry[]) => void;
  clear: () => void;
}

export const useCafeCartStore = create<CafeCartState>((set) => ({
  lines: {},

  increment: (item, notes) =>
    set((state) => {
      const cleanNotes = (notes ?? "").trim() || undefined;
      const key = buildCartLineKey(item.id, cleanNotes);
      const current = state.lines[key];
      const nextQty = Math.min(50, (current?.quantity ?? 0) + 1);
      return {
        lines: {
          ...state.lines,
          [key]: { lineKey: key, item, quantity: nextQty, notes: cleanNotes },
        },
      };
    }),

  incrementLine: (lineKey) =>
    set((state) => {
      const current = state.lines[lineKey];
      if (!current) {
        return state;
      }
      return {
        lines: {
          ...state.lines,
          [lineKey]: { ...current, quantity: Math.min(50, current.quantity + 1) },
        },
      };
    }),

  decrementLine: (lineKey) =>
    set((state) => {
      const current = state.lines[lineKey];
      if (!current) {
        return state;
      }
      if (current.quantity <= 1) {
        const copy = { ...state.lines };
        delete copy[lineKey];
        return { lines: copy };
      }
      return {
        lines: {
          ...state.lines,
          [lineKey]: { ...current, quantity: current.quantity - 1 },
        },
      };
    }),

  decrement: (itemId) =>
    set((state) => {
      const matchingKeys = Object.keys(state.lines).filter(
        (key) => state.lines[key]?.item.id === itemId,
      );
      const targetKey = matchingKeys[matchingKeys.length - 1];
      if (!targetKey) {
        return state;
      }
      const current = state.lines[targetKey];
      if (!current) {
        return state;
      }
      if (current.quantity <= 1) {
        const copy = { ...state.lines };
        delete copy[targetKey];
        return { lines: copy };
      }
      return {
        lines: {
          ...state.lines,
          [targetKey]: { ...current, quantity: current.quantity - 1 },
        },
      };
    }),

  replaceCart: (entries) =>
    set(() => {
      const next: Record<string, CartEntry> = {};
      for (const entry of entries) {
        if (entry.quantity > 0) {
          const key = entry.lineKey || buildCartLineKey(entry.item.id, entry.notes);
          next[key] = { ...entry, lineKey: key };
        }
      }
      return { lines: next };
    }),

  clear: () => set({ lines: {} }),
}));
