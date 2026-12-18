import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const workspaceRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@fannan/design-tokens'],
  outputFileTracingRoot: workspaceRoot,
  async redirects() {
    return [{ source: '/', destination: '/en', permanent: false }];
  },
};

export default nextConfig;
