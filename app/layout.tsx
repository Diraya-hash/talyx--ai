import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TALYX AI — Talent Intelligence Platform",
  description:
    "AI-powered Talent Management, Learning, Succession, and Development.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
