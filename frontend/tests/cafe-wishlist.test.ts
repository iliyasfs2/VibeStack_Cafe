import { beforeEach, describe, expect, it } from "vitest";

import {
  readSavedWishlist,
  saveWishlist,
  WISHLIST_STORAGE_KEY,
} from "@/features/cafe/cart-store";

describe("Cafe Wish List persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("reads empty array when nothing is stored", () => {
    expect(readSavedWishlist()).toEqual([]);
  });

  it("saves unique wishlisted item IDs and restores them cleanly", () => {
    saveWishlist(["item-1", "item-2", "item-1"]);
    expect(readSavedWishlist()).toEqual(["item-1", "item-2"]);
    expect(JSON.parse(window.localStorage.getItem(WISHLIST_STORAGE_KEY)!)).toEqual([
      "item-1",
      "item-2",
    ]);
  });
});
