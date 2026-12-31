import type { Metadata } from 'next';
import 'lenis/dist/lenis.css';
import '../styles/globals.css';
import SmoothScroll from '@/components/SmoothScroll';

const socialTitle = 'Mantis — Know your API. Test with evidence.';
const socialDescription =
  'Discover API routes from source, explore them in your terminal, and safely test local APIs. Try the open-source Mantis alpha on npm.';
const socialImage = {
  url: '/mantis-social-banner.png',
  width: 1440,
  height: 480,
  alt: 'Mantis — Know your API. Test with evidence.',
};

export const metadata: Metadata = {
  metadataBase: new URL('https://mantis-navy.vercel.app'),
  openGraph: {
    type: 'website',
    url: 'https://mantis-navy.vercel.app/',
    siteName: 'Mantis',
    title: socialTitle,
    description: socialDescription,
    images: [socialImage],
  },
  twitter: {
    card: 'summary_large_image',
    title: socialTitle,
    description: socialDescription,
    images: [socialImage],
  },
  title: 'Mantis — Discover your API. Test its limits.',
  description:
    'Point Mantis at your backend. It reads the code, maps every endpoint, and tests them safely. Then it shows you where your API breaks and the exact line to look at.',
  icons: {
    icon: { url: '/mantis-favicon.png', type: 'image/png', sizes: '333x333' },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </head>
      <body>
        <SmoothScroll>{children}</SmoothScroll>
      </body>
    </html>
  );
}
