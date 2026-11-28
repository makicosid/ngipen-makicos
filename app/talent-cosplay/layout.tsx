import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Talent Cosplay | NGIPEN – MAKICOS",
  description: "Jelajahi talent cosplay dan event MAKICOS, lihat portofolio, serta periksa kalender ketersediaan talent.",
  alternates: {
    canonical: "https://ngipen.my.id/talent-cosplay",
  },
  openGraph: {
    title: "Talent Cosplay | NGIPEN – MAKICOS",
    description: "Temukan talent cosplay dan event untuk kebutuhan acara, kolaborasi, serta project kreatif bersama MAKICOS.",
    url: "https://ngipen.my.id/talent-cosplay",
    siteName: "NGIPEN",
    locale: "id_ID",
    type: "website",
  },
};

export default function TalentCosplayLayout({ children }: { children: ReactNode }) {
  return children;
}
