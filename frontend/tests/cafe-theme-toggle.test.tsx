import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CAFE_THEME_STORAGE_KEY,
  CafeThemeToggle,
} from "@/features/cafe/components/cafe-theme-toggle";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

describe("CafeThemeToggle", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove(
      "dark",
      "theme-transitioning",
      "theme-opening",
      "theme-closing",
    );
  });

  it("toggles between warm light and dark themes and persists across multiple toggles", () => {
    render(
      <div>
        <CafeThemeToggle />
        <CafeThemeToggle />
      </div>,
    );
    const buttons = screen.getAllByRole("button");
    const firstBtn = buttons[0]!;
    const secondBtn = buttons[1]!;

    expect(document.documentElement.classList.contains("dark")).toBe(false);

    fireEvent.click(firstBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem(CAFE_THEME_STORAGE_KEY)).toBe("dark");
    expect(secondBtn.getAttribute("aria-label")).toBe("تغییر به تم روشن");

    fireEvent.click(secondBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem(CAFE_THEME_STORAGE_KEY)).toBe("light");
    expect(firstBtn.getAttribute("aria-label")).toBe("تغییر به تم تیره");
  });

  it("uses View Transition open/close classes when startViewTransition is supported", () => {
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });

    const observedClasses: string[][] = [];
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (cb: () => void) => {
        observedClasses.push(Array.from(document.documentElement.classList));
        cb();
        return {
          ready: Promise.reject(new Error("skip animation in jsdom")),
          finished: Promise.resolve(),
          updateCallbackDone: Promise.resolve(),
          skipTransition: () => {},
          types: new Set<string>(),
        };
      },
    });

    render(<CafeThemeToggle />);
    const btn = screen.getByRole("button");

    // Light -> Dark: opens circular reveal
    fireEvent.click(btn);
    expect(observedClasses[0]).toContain("theme-opening");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // Dark -> Light: closes circular reveal
    fireEvent.click(btn);
    expect(observedClasses[1]).toContain("theme-closing");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    Reflect.deleteProperty(document, "startViewTransition");
  });

  it("restores dark mode from localStorage on mount", () => {
    window.localStorage.setItem(CAFE_THEME_STORAGE_KEY, "dark");
    render(<CafeThemeToggle />);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
