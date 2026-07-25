import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "FICOS Voice",
    template: "%s · FICOS Voice",
  },
  description:
    "A browser-first workspace for AI-powered insurance lead intake and voice automation.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
