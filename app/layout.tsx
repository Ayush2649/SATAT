import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Instrument_Serif } from "next/font/google";
import "./globals.css";
import AuthProvider from "@/components/AuthProvider";
import { ToastProvider } from "@/components/ui/Toast";
import { ThemeProvider } from "@/components/ThemeProvider";
import KeyboardViewport from "@/components/KeyboardViewport";
import { PLAY_APP_SCRIPT } from "@/lib/playApp";

// Editorial Serif font for distinctive headings and milestones
const instrumentSerif = Instrument_Serif({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
});

// Font for headings and brand elements
const jakarta = localFont({
  src: [
    {
      path: "../fonts/PlusJakartaSans-SemiBold.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "../fonts/PlusJakartaSans-Bold.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-plus-jakarta",
  display: "swap",
});

// Font for body text, forms, navigation, etc.
const inter = localFont({
  src: [
    {
      path: "../fonts/Inter-Regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../fonts/Inter-Medium.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../fonts/Inter-SemiBold.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXTAUTH_URL || "https://satat.app"),
  title: "SATAT – Continuous, Sustainable Wellness",
  description: "Log meals with a photo or your voice, track workouts and plan your day. SATAT keeps nutrition, training and tasks in one calm place.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "SATAT",
  },
  icons: {
    icon: [
      {
        url: "/satat-favicon-96.png?v=4",
        sizes: "96x96",
        type: "image/png",
      },
      {
        url: "/satat-icon-512.png?v=4",
        sizes: "512x512",
        type: "image/png",
      },
      {
        url: "/satat-icon-192.png?v=4",
        sizes: "192x192",
        type: "image/png",
      },
    ],
    apple: [
      {
        url: "/apple-touch-icon.png?v=4",
        sizes: "180x180",
        type: "image/png",
      },
    ],
    shortcut: "/favicon.ico?v=4",
  },
  openGraph: {
    title: "SATAT – Continuous, Sustainable Wellness",
    description: "Log meals with a photo or your voice, track workouts and plan your day. SATAT keeps nutrition, training and tasks in one calm place.",
    siteName: "SATAT",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "SATAT – Continuous, Sustainable Wellness",
    description: "Log meals with a photo or your voice, track workouts and plan your day. SATAT keeps nutrition, training and tasks in one calm place.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F3EC" },
    { media: "(prefers-color-scheme: dark)", color: "#0A0D0B" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${jakarta.variable} ${inter.variable} ${instrumentSerif.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PLAY_APP_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        <KeyboardViewport />
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={true}
          disableTransitionOnChange
        >
          <AuthProvider>
            <ToastProvider>{children}</ToastProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
