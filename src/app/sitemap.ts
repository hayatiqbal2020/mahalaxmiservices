import type { MetadataRoute } from "next";
import { serviceHref, services } from "@/lib/services";
import { site } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: site.url, changeFrequency: "monthly", priority: 1 },
    ...services.map((s) => ({
      url: `${site.url}${serviceHref(s)}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
  ];
}
