import { existsSync, readdirSync } from 'node:fs';
import type { NextConfig } from 'next';

// The short films that exist, so that a page never asks for one that was not made yet (see MEDIA.md).
const CLIPS = existsSync('public/media') ? readdirSync('public/media').filter((f) => f.endsWith('.mp4')).map((f) => f.slice(0, -4)) : [];

// The sandbox that runs submitted code (public/run/frame.html). It has no network, no
// cookies and no storage, and only this site may show it.
const SANDBOX = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Only for client/Dockerfile: a small folder that runs without node_modules.
  output: process.env.STANDALONE ? 'standalone' : undefined,
  // The styles come with the page: one request less before anything is drawn.
  experimental: { inlineCss: true },
  env: { NEXT_PUBLIC_CLIPS: CLIPS.join(',') },
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=()' },
      ],
    },
    { source: '/run/:path*', headers: [{ key: 'Content-Security-Policy', value: SANDBOX }] },
    { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    { source: '/pyodide/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
  ],
};

export default nextConfig;
