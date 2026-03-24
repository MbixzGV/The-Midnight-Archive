import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { Providers } from '@/components/Providers';
import '@/styles/globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title:       'The Midnight Archive',
  description: 'Comunidad chilena — voz, chat y más',
  manifest:    '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#0a0a0a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="dark">
      <body className={`${inter.variable} font-sans bg-[hsl(var(--background))] text-[hsl(var(--foreground))] antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
