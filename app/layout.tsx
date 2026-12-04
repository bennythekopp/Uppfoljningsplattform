import './update-v16.css';
import './update-v17.css';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import './people.css';
import './navigation.css';
import './kp.css';
import './exam.css';
import './admin.css';
import './sorting.css';
import './role-preview.css';
import './panel.css';
import './print.css';
import './smooth.css';
import './document-page.css';
import './grundschema.css';
import './appearance.css';
import './update-v5.css';
import './update-v6.css';
import './update-v7.css';
import './update-v8.css';
import './update-v11.css';
import './update-v12.css';
import './update-v13.css';
import './update-v14.css';
import './update-v15.css';
import AppearanceProvider from './appearance-provider';
import { appearanceBootScript } from './appearance-settings';
export const metadata: Metadata = {
  title: 'TC Boden',
  robots: { index: false, follow: false },
  description: 'Uppföljning av utbildning och bedömning per elev',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, title: 'TC Boden', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#292929' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="sv" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootScript }} />
      </head>
      <body>
        <AppearanceProvider>{children}</AppearanceProvider>
      </body>
    </html>
  );
}
