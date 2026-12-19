import type { Metadata, Viewport } from "next";
import { Geologica } from "next/font/google";
import "./globals.css";

const geologica = Geologica({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-geologica",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MouseWifi — Controle seu PC pelo celular na rede local",
  description:
    "Agente Python para PC com visualização da tela ao vivo, listagem de computadores conectados e aplicativo nativo para celular.",
};

export const viewport: Viewport = {
  themeColor: "#070b10",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={geologica.variable}>
      <body>{children}</body>
    </html>
  );
}
