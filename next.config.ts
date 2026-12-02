import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Server Actions refuse bodies over 1 MB by default, which blocks photos and leave files.
    // Vercel itself refuses over 4.5 MB, so the app limits (lib/upload-limits.ts) stay at 4 MB.
    serverActions: { bodySizeLimit: "4.5mb" },
  },
};

export default nextConfig;
