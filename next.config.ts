import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Customers' private quotation links stay out of search engines.
  headers: async () => [
    {
      source: "/q/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
  // Files the quotation PDF reads while running.
  outputFileTracingIncludes: {
    "/**/pdf": ["./src/fonts/*.ttf", "./public/icons/logo-horizontal.png"],
  },
};

export default nextConfig;
