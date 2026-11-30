import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/600.css";
import "@fontsource/vazirmatn/700.css";
import "@fontsource/vazirmatn/800.css";
import "@fontsource/vazirmatn/900.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { CafeThemeSync } from "@/features/cafe/components/cafe-theme-toggle";
import { ErrorMonitor } from "@/shared/ui/error-monitor";

import "./globals.css";

export const metadata: Metadata = {
  title: "کافه وایب | منوی دیجیتال و سفارش سر میز",
  description: "کافه وایب — قهوه تخصصی، شیرینی روز و سفارش سریع سر میز",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("vs_cafe_theme");if(t==="dark"){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}else{document.documentElement.classList.remove("dark");document.documentElement.style.colorScheme="light";}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-cafe-bg text-cafe-fg antialiased transition-colors duration-300 selection:bg-cafe-accent/25">
        <CafeThemeSync />
        <ErrorMonitor />
        {children}
      </body>
    </html>
  );
}
