import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { themeCss } from '@/lib/theme';
import './globals.css';

/** El título lo pone cada pantalla. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="es" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <head>
        <style nonce={nonce}>{themeCss()}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
