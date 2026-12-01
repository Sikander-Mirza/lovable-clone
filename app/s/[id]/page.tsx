"use client";

import { use } from "react";
import SiteViewer from "@/components/SiteViewer";

/** Public, read-only view of a shared project. Anyone with the link can open it. */
export default function SharedSite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <SiteViewer kind="share" slug={id} />;
}
