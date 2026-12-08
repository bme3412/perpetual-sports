import type { Metadata } from "next";
import { Newsreader, Barlow_Condensed, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { UniverseProvider } from "@/lib/store";
import { Masthead } from "@/components/Masthead";

const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin", "latin-ext"], style: ["normal", "italic"] });
const barlow = Barlow_Condensed({ variable: "--font-barlow", subsets: ["latin", "latin-ext"], weight: ["500", "600", "700"] });
const plex = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin", "latin-ext"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "The Roster Almanac — Historical NBA Roster Lab",
  description: "Build, compare and stress-test fantasy rosters from every season of NBA history.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${newsreader.variable} ${barlow.variable} ${plex.variable} antialiased`}>
      <body className="min-h-screen">
        <UniverseProvider>
          <Masthead />
          <main className="mx-auto max-w-[1440px] px-4 pb-24 md:px-8">{children}</main>
        </UniverseProvider>
      </body>
    </html>
  );
}
