import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VideoStudio IA",
  description: "Criação de vídeos com IA: personagens, cenários e clipes por projeto",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  // viewport-fit=cover libera env(safe-area-inset-*) para as barras inferiores no iPhone
  viewportFit: "cover",
  themeColor: "#1a1626",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
