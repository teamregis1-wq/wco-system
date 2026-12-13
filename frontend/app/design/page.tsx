import { notFound } from "next/navigation";
import type { Metadata } from "next";
import DesignShowcase from "@/components/ui/DesignShowcase";
// Workspace patterns (list card, Inspector, resize handles) are shown here too.
import "@/styles/workspace.css";

export const metadata: Metadata = {
  title: "ATLAS design system (development)",
  robots: { index: false, follow: false },
};

/** Development-only component reference. Production builds serve a 404 here. */
export default function DesignPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DesignShowcase />;
}
