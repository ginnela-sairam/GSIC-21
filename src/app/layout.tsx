import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";
import { OfflineIndicator } from "@/components/gsic/OfflineIndicator";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const APP_BASE_URL = process.env.APP_URL || "https://gsic21.org";

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(APP_BASE_URL),
  title: "GSIC-21 — Open 64-Bit Cloud-Chip Studio & Silicon Architecture",
  description:
    "Design custom 64-bit RV64GC-X and 32-bit AISC-1 cloud chips, pair phones via QR, run WebGPU AI, and export Sky130 SystemVerilog RTL.",
  keywords: [
    "GSIC-21",
    "cloud chip",
    "RV64GC-X",
    "AISC-1",
    "virtual integrated circuit",
    "open source hardware",
    "SystemVerilog",
    "Sky130",
    "WebGPU NPU",
    "MANAS-X",
    "TEJAS-2",
    "Sairam Ginnela",
  ],
  authors: [{ name: "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)" }],
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "GSIC-21",
  },
  icons: {
    icon: [
      { url: "/logo.svg", type: "image/svg+xml" },
      { url: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "GSIC-21 — Open 64-Bit Cloud-Chip Studio & Silicon Architecture",
    description:
      "Design custom 64-bit RV64GC-X and 32-bit AISC-1 cloud chips, pair phones via QR, run WebGPU AI, and export Sky130 SystemVerilog RTL.",
    siteName: "GSIC-21",
    type: "website",
    url: APP_BASE_URL,
    images: [
      {
        url: "/og-gsic21.png",
        width: 1200,
        height: 630,
        alt: "GSIC-21 v3.0 — Open 64-Bit Cloud-Chip Studio & Silicon Architecture",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "GSIC-21 — Open 64-Bit Cloud-Chip Studio & Silicon Architecture",
    description:
      "Define a custom 64-bit cloud chip in one file, pair any phone via QR, run WebGPU AI, and synthesize Sky130 SystemVerilog RTL.",
    images: ["/og-gsic21.png"],
  },
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "GSIC-21 Cloud-Chip Studio",
  alternateName: "Global System of Integrated Circuits",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "All",
  softwareVersion: "3.0.0",
  license: "https://www.apache.org/licenses/LICENSE-2.0",
  description:
    "Open-source 64-bit RV64GC-X and 32-bit AISC-1 cloud-chip design studio, QR phone bridge, WebGPU ONNX neural engine, and IEEE 1800 SystemVerilog Sky130 RTL synthesizer.",
  creator: {
    "@type": "Person",
    name: "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
  },
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
        {children}
        <OfflineIndicator />
        <Toaster />
        <SonnerToaster theme="dark" richColors position="bottom-right" />
      </body>
    </html>
  );
}
