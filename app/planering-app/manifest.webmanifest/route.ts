export function GET() {
  return Response.json(
    {
      name: 'TC Boden Planering',
      short_name: 'Planering',
      description: 'Veckoplanering med behörighetsstyrda ändringsförslag',
      lang: 'sv',
      start_url: '/planering-app',
      scope: '/planering-app',
      display: 'standalone',
      background_color: '#17191b',
      theme_color: '#292929',
      icons: [
        { src: '/planning-app/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/planning-app/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/planning-app/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Cache-Control': 'public, max-age=3600' } },
  );
}
