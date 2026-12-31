/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["maplibre-gl"],
  experimental: {
    serverComponentsExternalPackages: ["pg", "pg-native", "pg-cloudflare"],
  },
};

export default nextConfig;
