import type { Metadata } from "next";
import { DM_Sans, Fredoka } from "next/font/google";
import "./globals.css";

// Direction « Foyer » : Fredoka (titres, arrondie) + DM Sans (texte, très lisible).
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });
const fredoka = Fredoka({ variable: "--font-fredoka", subsets: ["latin"], weight: ["500", "600"] });

export const metadata: Metadata = {
  title: { default: "DPE CRM", template: "%s · DPE CRM" },
  description: "Suivi des logements ayant fait un diagnostic de performance énergétique",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${dmSans.variable} ${fredoka.variable}`}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
