import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: false,
  // The dev overlay badge sits on top of the action buttons at the bottom left.
  devIndicators: false,
}

export default nextConfig
