import type { Metadata } from "next";
import { Newsreader, Barlow_Condensed, IBM_Plex_Mono, Alfa_Slab_One, Anton, Outfit } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { UniverseProvider } from "@/lib/store";
import { Masthead } from "@/components/Masthead";

const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin", "latin-ext"], style: ["normal", "italic"] });
const barlow = Barlow_Condensed({ variable: "--font-barlow", subsets: ["latin", "latin-ext"], weight: ["500", "600", "700"], style: ["normal", "italic"] });
const plex = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin", "latin-ext"], weight: ["400", "500", "600"] });

// the lettering of the team marks (components/Mark.tsx), one face for each rule era; Barlow italic is the fourth
const slab = Alfa_Slab_One({ variable: "--font-slab", subsets: ["latin"], weight: "400" });
const anton = Anton({ variable: "--font-anton", subsets: ["latin"], weight: "400" });
const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"], weight: ["800"] });

export const metadata: Metadata = {
  title: "Perpetual Sports — The court that never goes dark",
  description: "All of NBA history, playing live, right now. A new cup of the game's greatest teams every day, a ladder of every team by strength, and a lab to build a team of your own.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${newsreader.variable} ${barlow.variable} ${plex.variable} ${slab.variable} ${anton.variable} ${outfit.variable} antialiased`}>
      <body className="min-h-screen">
        <UniverseProvider>
          <Masthead />
          <main className="mx-auto max-w-[1440px] px-4 pb-12 md:px-8">{children}</main>
          {/* room underneath for the Lab's roster dock, which is fixed to the bottom edge */}
          <footer className="mx-auto max-w-[1440px] px-4 pb-24 md:px-8">
            <div className="label flex flex-wrap gap-x-6 gap-y-1 border-t border-rule pt-3 text-[0.72rem] text-muted">
              <Link href="/methodology" className="hover:text-ink">Methodology</Link>
              <Link href="/credits" className="hover:text-ink">Photo credits</Link>
              <span>Simulated games · unvalidated model</span>
            </div>
          </footer>
        </UniverseProvider>
      </body>
    </html>
  );
}
