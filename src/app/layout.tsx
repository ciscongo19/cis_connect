import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import { APPEARANCE_BOOT_SCRIPT, CANVAS_COLORS } from "@/shared/domain/appearance";
import { PwaRegister } from "@/ui/pwa/pwa-register";
import { DevtoolsGuard } from "@/ui/shell/devtools-guard";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "CIS Connect", template: "%s · CIS Connect" },
  description: "Plateforme privée de communication et de collaboration de CIS Congo",
  applicationName: "CIS Connect",
  appleWebApp: { capable: true, title: "CIS Connect", statusBarStyle: "black-translucent" },
  // Logo CIS Connect : net à toutes les tailles, avec un repli pour les navigateurs sans SVG.
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/favicon.ico", sizes: "32x32" }], apple: "/icons/apple-touch-icon.png" },
  formatDetection: { telephone: false },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: CANVAS_COLORS.dark,
  colorScheme: "dark light",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning : data-theme / data-accent sont posés par le script avant l'hydratation.
    <html lang="fr" className={`${poppins.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT_SCRIPT }} />
      </head>
      <body className="h-full">
        {children}
        <PwaRegister />
        <DevtoolsGuard />
      </body>
    </html>
  );
}
