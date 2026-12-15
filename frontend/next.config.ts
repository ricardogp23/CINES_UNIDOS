import type { NextConfig } from "next";

const API_URL =
  process.env.BACKEND_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:8010";

/**
 * El backend FastAPI se consume a través de /backend/* (mismo origen para el navegador).
 * - En Vercel: configure NEXT_PUBLIC_API_URL=https://tu-backend.onrender.com
 * - En Docker Compose: BACKEND_INTERNAL_URL=http://backend:8010
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(process.env.DOCKER_BUILD === "1" ? { output: "standalone" as const } : {}),
  async rewrites() {
    return [
      {
        source: "/backend/:path*",
        destination: `${API_URL}/:path*`,
      },
    ];
  },
};

export default nextConfig;
