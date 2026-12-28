import type { MetadataRoute } from 'next';

// Lets phones and computers install CodeVerity like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CodeVerity', short_name: 'CodeVerity', description: 'Code review that shows its proof.',
    id: '/', start_url: '/dashboard', scope: '/', display: 'standalone', background_color: '#17171a', theme_color: '#17171a',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [{ name: 'New review', url: '/new' }, { name: 'Daily challenge', url: '/learn?tab=daily' }],
  };
}
