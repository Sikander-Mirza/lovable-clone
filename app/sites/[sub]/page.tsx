"use client";

import { use } from "react";
import SiteViewer from "@/components/SiteViewer";

/** A project published on <name>.<root domain>; middleware.ts rewrites the subdomain to this route. */
export default function PublishedSite({ params }: { params: Promise<{ sub: string }> }) {
  const { sub } = use(params);
  return <SiteViewer kind="site" slug={sub} />;
}
