import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import { Providers } from "@/app/Providers";
import "@/styles/index.css";

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Cine Ledger",
  description: "Production Finance Operating System",
};

export const viewport: Viewport = {
  themeColor: "#FAFAFA",
};

// Cine Ledger is an authenticated, fully client-rendered SPA — there is no SEO
// value in static prerendering, and several pages use useSearchParams (which
// triggers a CSR-bailout error during static export). Forcing dynamic rendering
// app-wide opts every route out of static generation, fixing those errors.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${manrope.variable} antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
