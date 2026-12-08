import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    unoptimized: true,
  },
  // Khu quản trị v2 đã chuyển về /admin/* (thay chỗ quản trị v1) — giữ link cũ
  async redirects() {
    return [
      {
        source: "/admin/v2/:path*",
        destination: "/admin/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
