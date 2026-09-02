import type { Metadata } from "next";
import "./globals.css";

/**
 * No web fonts.
 *
 * The scaffold used next/font/google, which fetches Geist from
 * fonts.googleapis.com at build and on every dev recompile. Behind a proxy or
 * offline that fails, floods the terminal with retry warnings, and silently
 * falls back to a system font anyway — so the download was buying nothing that
 * was actually being rendered.
 *
 * A system stack (see globals.css) is faster, works offline, and means the app
 * makes no request to Google to render a page. For a tool whose whole premise
 * is being careful about what reaches Google (PRD §07), that is a small bonus
 * rather than a compromise.
 */

export const metadata: Metadata = {
  title: "Job Sifter",
  description:
    "Search job boards, filter out what breaks your rules, and see exactly what was filtered and why.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
