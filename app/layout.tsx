import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, Fraunces, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-serif',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ASCII Love Studio',
  description:
    'Animated ASCII portrait and code art gift generator with multilingual love streams, interactive canvas effects, and client-side PNG, GIF, video, and text exports.',
  openGraph: {
    title: 'ASCII Love Studio',
    description:
      'Animated ASCII portrait and code art gift generator with multilingual love streams, interactive canvas effects, and client-side PNG, GIF, video, and text exports.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ASCII Love Studio',
    description:
      'Animated ASCII portrait and code art gift generator with multilingual love streams, interactive canvas effects, and client-side PNG, GIF, video, and text exports.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${fraunces.variable} ${jetbrainsMono.variable} dark`}
    >
      <body
        suppressHydrationWarning
        className="bg-[#09090b] text-zinc-100 font-sans antialiased selection:bg-rose-500/30 selection:text-rose-100 overflow-x-hidden"
      >
        {children}
      </body>
    </html>
  );
}
