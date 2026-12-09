import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "GSIC-21 — Global System of Integrated Circuits (OMKAR v1.0)",
  description:
    "Free, open-source cloud silicon platform for the 21st century. 11 languages, 15 ratified standards, 4 SDKs, TEJAS post-GPU dataflow fabric, MANAS integer AI, and GUBR-1 Universal Block Runtime.",
  keywords: [
    "GSIC-21",
    "cloud chip",
    "virtual integrated circuit",
    "AISC",
    "adaptive instruction set",
    "open source hardware",
    "RISC-V alternative",
    "GASM",
    "simulator",
    "Sairam Ginnela",
    "Z.AI",
  ],
  authors: [{ name: "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)" }, { name: "Z.AI" }],
  icons: {
    icon: "/logo.svg",
  },
  openGraph: {
    title: "GSIC-21 — Global System of Integrated Circuits (OMKAR v1.0)",
    description:
      "Free, open-source cloud silicon platform for the 21st century. 11 languages, 15 ratified standards, 4 SDKs, TEJAS post-GPU dataflow fabric, MANAS integer AI, and GUBR-1 Universal Block Runtime.",
    siteName: "GSIC-21",
    type: "website",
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
        {children}
        <Toaster />
        <SonnerToaster theme="dark" richColors position="bottom-right" />
      </body>
    </html>
  );
}
