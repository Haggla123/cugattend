import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, Spline_Sans_Mono } from 'next/font/google';
import { AppProviders } from '@/components/providers';
import './globals.css';

const instrumentSans = Instrument_Sans({
  variable: '--font-instrument-sans',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
});

const splineSansMono = Spline_Sans_Mono({
  variable: '--font-spline-sans-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
});

export const metadata: Metadata = {
  title: 'CUG Attend | Catholic University of Ghana Attendance Platform',
  description:
    'Official verified campus attendance and identity verification platform for Catholic University of Ghana using dynamic QR codes, WebAuthn device passkeys, venue geofencing, and live selfie evidence.',
  icons: {
    icon: '/cug-crest-mark.png',
    apple: '/cug-crest-mark.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#176B3A',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${splineSansMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#FAF9FC] text-[#1B1B1E] flex flex-col">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
