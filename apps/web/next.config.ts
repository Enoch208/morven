import type { NextConfig } from 'next';

// Static, client-rendered export (TRD §19.2): local model initialization must run in the
// browser after a user gesture, and nothing needs SSR.
//
// Built with webpack, not Turbopack: the shared workspace packages (@morven/domain,
// @morven/policy) use NodeNext-style `./x.js` imports of `.ts` sources, which needs
// `resolve.extensionAlias`. Turbopack has no equivalent yet.
const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ['@morven/domain', '@morven/policy'],
  reactStrictMode: true,
  // Don't generate AGENTS.md in the app folder.
  agentRules: false,
  webpack: (cfg) => {
    cfg.resolve = cfg.resolve ?? {};
    cfg.resolve.extensionAlias = { '.js': ['.ts', '.tsx', '.js'] };
    return cfg;
  },
};
export default config;
