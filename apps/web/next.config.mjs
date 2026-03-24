const BACKEND = process.env.BACKEND_URL || 'http://localhost:3000';
const PROD_DOMAIN = process.env.PRODUCTION_DOMAIN || 'tu-dominio.cl';

const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [],
  },
  async rewrites() {
    return [
      { source: '/api/:path*',       destination: `${BACKEND}/api/:path*` },
      { source: '/uploads/:path*',   destination: `${BACKEND}/uploads/:path*` },
      { source: '/bot/stream',       destination: `${BACKEND}/bot/stream` },
      { source: '/rnnoise/:path*',   destination: `${BACKEND}/rnnoise/:path*` },
      { source: '/socket.io/:path*', destination: `${BACKEND}/socket.io/:path*` },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options',             value: 'DENY' },
          { key: 'X-Content-Type-Options',       value: 'nosniff' },
          { key: 'Cross-Origin-Opener-Policy',   value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'http',  hostname: 'localhost' },
      { protocol: 'https', hostname: PROD_DOMAIN },
    ],
  },
};

export default nextConfig;
