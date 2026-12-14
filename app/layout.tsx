import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "Soundscript — Audio to text",
  description: "Turn English and French MP3 recordings into editable transcripts and subtitles.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return <html lang="en"><body>{children}</body></html>;
}
