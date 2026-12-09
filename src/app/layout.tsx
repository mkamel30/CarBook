import './globals.css';
import type { Metadata, Viewport } from 'next';
import { I18nProvider } from '@/i18n/context';
import { ThemeProvider } from '@/theme/context';

export const metadata: Metadata = {
  title: "CarBook | دفتر ومتابعة صيانة واستهلاك السيارة",
  description: "CarBook - نظام ذكي وبسيط لتسجيل ومتابعة صيانة وبنزين السيارات مع التنبيهات الدورية والتقارير",
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
      { url: '/icons/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'CarBook',
    statusBarStyle: 'black-translucent',
  },
};

// viewport-fit=cover + themeColor so the installed PWA (iOS/Android) blends its
// safe-area insets with the app chrome; themeColor must live here in Next 15.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f172a',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" data-theme="material">
      <head>
        {/* Cairo is self-hosted from /fonts (see globals.css @font-face), so the
            only remote font host is gone: no network dependency at first paint,
            and the APK renders the same Arabic as the web app. Preloaded with
            `crossorigin` because font requests are always CORS-mode. */}
        <link
          rel="preload"
          href="/fonts/cairo-arabic.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body className="min-h-screen bg-slate-900 text-slate-100 font-sans antialiased">
        <ThemeProvider>
          <I18nProvider>
            {children}
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
