import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  allowedDevOrigins: [
    "**.run.app",
    "*.run.app",
    "**.google.com",
    "*.google.com",
    "**.googleusercontent.com",
    "*.googleusercontent.com",
    "**.gstatic.com",
    "*.gstatic.com",
    "**.web.app",
    "*.web.app",
    "**.firebaseapp.com",
    "*.firebaseapp.com",
    "**.cloudshell.dev",
    "**.cloudworkstations.dev",
    "**.vercel.app",
    "127.0.0.1",
    "**.localhost",
    "localhost",
  ],
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
