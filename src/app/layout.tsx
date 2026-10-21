import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "IRL Tracking",
  description: "Mapa de planta en tiempo real con la ubicación y la ruta de cada carga",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="h-full">
      <body className="flex min-h-full flex-col antialiased">{children}</body>
    </html>
  );
}
