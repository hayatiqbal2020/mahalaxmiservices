// Who opened a customer's private quotation link. Saved by view-record.ts.
export type ViewAction = "page" | "pdf_view" | "pdf_download";
export const VIEW_ACTIONS: Record<ViewAction, string> = {
  page: "Opened the quotation",
  pdf_view: "Viewed the PDF",
  pdf_download: "Downloaded the PDF",
};

export type QuotationView = {
  id: number; quotation_id: number; at: string; action: ViewAction; visitor: string; device: string; city: string; ip: string | null;
};
export type ViewSummary = {
  quotation_id: number; views: number; pdf_views: number; downloads: number; visitors: number; last_at: string | null; tracked: boolean;
};

export const viewsSetupMessage =
  "Customer views need a one-time database update: run supabase/011_quotation_views.sql in the Supabase SQL Editor.";

// Programs that open links on their own, such as the ones making the preview
// in a WhatsApp chat. (Cubot is a make of phone.)
const ROBOTS = /(?<!cu)bot\b|crawl|spider|preview|facebookexternalhit|facebookcatalog|meta-external|whatsapp|slurp|headless|lighthouse|curl|wget|python|okhttp|node/i;
export const isRobot = (userAgent: string) => !userAgent || ROBOTS.test(userAgent);

const first = (list: [RegExp, string][], userAgent: string) => list.find(([test]) => test.test(userAgent))?.[1];

// "Chrome on Android". The order matters: most browsers also claim to be
// Chrome or Safari.
export function deviceName(userAgent: string) {
  const browser = first([
    [/Instagram/, "Instagram"], [/FBAN|FBAV/, "Facebook"], [/SamsungBrowser/, "Samsung Internet"], [/Edg(e|A|iOS)?\//, "Edge"],
    [/OPR\/|Opera/, "Opera"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"],
  ], userAgent) ?? "Unknown browser";
  const system = first([
    [/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Macintosh/, "Mac"], [/CrOS/, "Chromebook"],
    [/Linux/, "Linux"],
  ], userAgent);
  return system ? `${browser} on ${system}` : browser;
}

const times = (n: number) => (n === 1 ? "once" : `${n} times`);

// "Viewed 4 times on 2 devices. PDF downloaded once."
export function summaryText(s: ViewSummary) {
  if (!s.last_at) return "";
  const pdf = [s.pdf_views && `viewed ${times(s.pdf_views)}`, s.downloads && `downloaded ${times(s.downloads)}`].filter(Boolean).join(" and ");
  const devices = `on ${s.visitors} ${s.visitors === 1 ? "device" : "devices"}`;
  if (!s.views) return `PDF ${pdf} ${devices}.`;
  return `Viewed ${times(s.views)} ${devices}.${pdf && ` PDF ${pdf}.`}`;
}
