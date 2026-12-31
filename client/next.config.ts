import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Export static HTML/CSS/JS in production for Cloudflare Workers Static Assets ($0/mo, edge fast)
  output: isProd ? 'export' : undefined,
  images: {
    unoptimized: true,
  },
  ...(!isProd
    ? {
        async rewrites() {
          return [
            {
              source: '/api/:path*',
              destination: `${API_URL}/api/:path*`,
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
