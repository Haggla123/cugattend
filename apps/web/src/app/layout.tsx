import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, Red_Hat_Text, Spline_Sans_Mono } from 'next/font/google';
import { AppProviders } from '@/components/providers';
import './globals.css';

const redHatText = Red_Hat_Text({
  variable: '--font-red-hat-text',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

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
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0F274A',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${redHatText.variable} ${instrumentSans.variable} ${splineSansMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#FAF9FC] text-[#1B1B1E] flex flex-col">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
