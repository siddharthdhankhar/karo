import type { Metadata } from "next";
import { ApplicationWorkspace } from "@/components/workspace/ApplicationWorkspace";

export const metadata: Metadata = { title: "Application workspace" };

export default async function ApplicationWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ApplicationWorkspace id={id} />;
}
