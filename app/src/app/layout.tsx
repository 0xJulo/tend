import type { Metadata } from "next";
import { Instrument_Sans, Inter } from "next/font/google";
import { Providers } from "./providers";
import { Navbar } from "@/components/layout/Navbar";
import { FaucetCallout } from "@/components/layout/FaucetCallout";
import "./globals.css";

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Tend — Social Investing on Solana",
  description:
    "Discover, create, and invest in Creator 4 vaults on Solana Devnet.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-tend-bg text-tend-text font-sans">
        <Providers>
          <Navbar />
          <main className="flex-1 w-full pb-20">{children}</main>
          <FaucetCallout />
        </Providers>
      </body>
    </html>
  );
}
