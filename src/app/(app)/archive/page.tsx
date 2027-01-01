import type { Metadata } from "next";
import { ArchiveView } from "@/components/views/ArchiveView";

export const metadata: Metadata = { title: "Archive" };

export default function ArchivePage() {
  return <ArchiveView />;
}
