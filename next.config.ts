import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Customers' private quotation, invoice, receipt and credit note links stay out of search engines.
  headers: async () => [
    {
      source: "/:kind(q|i|r|c)/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
  // Files the quotation, invoice, receipt and credit note PDFs read while running.
  outputFileTracingIncludes: {
    "/**/pdf": ["./src/fonts/*.ttf", "./public/icons/logo-horizontal.png"],
  },
};

export default nextConfig;
