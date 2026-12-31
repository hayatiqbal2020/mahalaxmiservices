import { fromPaise, toPaise } from "./money.ts";

// Products & Services: the allowed values, and the checks used by both the
// form in the browser and the server action that saves it.
export const PRODUCT_TYPES = [
  { value: "product", label: "Product" },
  { value: "service", label: "Service" },
] as const;
export const PRODUCT_CATEGORIES = ["Extinguisher", "Refilling", "Hydro Testing", "AMC", "Spare Part", "Other"];
export const PRODUCT_UNITS = ["Nos", "Kg", "Set", "Visit", "Year", "Job"];

// A row of the `products` table.
export type Product = {
  id: number;
  type: string;
  category: string;
  name: string;
  size: string;
  unit: string;
  hsn_sac: string | null;
  default_rate: number;
  wholesale_price?: number | null; // for admins only, never on quotations
  gst_percent: number | null;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export const PRODUCT_FIELDS = [
  "type", "category", "name", "size", "unit", "hsn_sac", "default_rate", "wholesale_price", "gst_percent", "description",
] as const;
export type ProductField = (typeof PRODUCT_FIELDS)[number];
export type ProductInput = Record<ProductField, string>; // as typed in the form
export type ProductErrors = Partial<Record<ProductField, string>>;

export const typeLabel = (v: string) => PRODUCT_TYPES.find((t) => t.value === v)?.label ?? v;
export const productTitle = (p: Pick<Product, "name" | "size">) => [p.name, p.size].filter(Boolean).join(" ");

// Codes for "no such table": the products database update has not been run.
export const NO_PRODUCTS_TABLE = ["PGRST205", "42P01"];
export const productsSetupMessage =
  "Products & Services needs a one-time database update: run supabase/006_products.sql and then supabase/008_wholesale_price.sql in the Supabase SQL Editor.";
// Code for "no such column": the wholesale price update has not been run.
export const NO_COLUMN = "PGRST204";
export const wholesaleSetupMessage =
  "Wholesale price needs a one-time database update: run supabase/008_wholesale_price.sql in the Supabase SQL Editor.";
export const usedMessage =
  "This item is used in a quotation or invoice, so it cannot be deleted. Deactivate it instead: it stays on old documents but can no longer be picked for new ones.";

const oneSpace = (v: string) => v.replace(/\s+/g, " ").trim();

// Checks what was typed. `values` is ready to save when there are no errors.
export function checkProduct(input: Partial<Record<ProductField, unknown>>) {
  const typed = (key: ProductField) => {
    const v = input[key];
    return typeof v === "string" ? v : "";
  };
  const errors: ProductErrors = {};
  const type = typed("type");
  const category = typed("category");
  const unit = typed("unit");
  const name = oneSpace(typed("name"));
  const size = oneSpace(typed("size"));
  const hsn = typed("hsn_sac").replace(/\s/g, "");
  const description = typed("description").replace(/\r\n/g, "\n").trim();
  const rate = toPaise(typed("default_rate"));
  const wholesaleText = typed("wholesale_price").trim();
  const wholesale = wholesaleText ? toPaise(wholesaleText) : null;
  const gstText = typed("gst_percent").replace(/[%\s]/g, "");
  const gst = gstText ? toPaise(gstText) : null; // hundredths of a percent

  if (!PRODUCT_TYPES.some((t) => t.value === type)) errors.type = "Choose product or service.";
  if (!PRODUCT_CATEGORIES.includes(category)) errors.category = "Choose a category.";
  if (!PRODUCT_UNITS.includes(unit)) errors.unit = "Choose a unit.";
  if (!name) errors.name = "Enter a name.";
  else if (name.length > 160) errors.name = "Use 160 characters or fewer.";
  if (size.length > 40) errors.size = "Use 40 characters or fewer.";
  if (hsn && !/^\d{4,8}$/.test(hsn)) errors.hsn_sac = "HSN/SAC is 4 to 8 digits.";
  if (!typed("default_rate").trim()) errors.default_rate = "Enter the rate. It can be 0.";
  else if (rate === null) errors.default_rate = "Enter an amount of 0 or more, such as 1250 or 1250.50.";
  if (wholesaleText && wholesale === null) errors.wholesale_price = "Enter an amount of 0 or more, such as 1250 or 1250.50.";
  if (gstText && (gst === null || gst > 10000)) errors.gst_percent = "Enter a percentage from 0 to 100.";
  if (description.length > 1000) errors.description = "Use 1000 characters or fewer.";

  return {
    errors,
    values: {
      type,
      category,
      name,
      size,
      unit,
      hsn_sac: hsn || null,
      default_rate: fromPaise(rate ?? 0),
      wholesale_price: wholesale === null ? null : fromPaise(wholesale),
      gst_percent: gst === null ? null : fromPaise(gst),
      description: description || null,
    },
  };
}

// The list page's address: /admin/products?q=abc&type=product&page=2
export const PRODUCT_SORTS = [
  { value: "name", label: "Name A–Z", column: "name", ascending: true },
  { value: "-name", label: "Name Z–A", column: "name", ascending: false },
  { value: "rate", label: "Rate: low to high", column: "default_rate", ascending: true },
  { value: "-rate", label: "Rate: high to low", column: "default_rate", ascending: false },
] as const;

export type ProductQuery = { q: string; type: string; category: string; status: string; sort: string; page: number };

export function readProductQuery(params: Record<string, string | string[] | undefined>): ProductQuery {
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const oneOf = (key: string, allowed: readonly string[]) => (allowed.includes(get(key)) ? get(key) : "");
  return {
    q: oneSpace(get("q")).slice(0, 80),
    type: oneOf("type", PRODUCT_TYPES.map((t) => t.value)),
    category: oneOf("category", PRODUCT_CATEGORIES),
    status: oneOf("status", ["active", "inactive"]),
    sort: oneOf("sort", PRODUCT_SORTS.map((s) => s.value)) || "name",
    page: /^[1-9]\d{0,5}$/.test(get("page")) ? Number(get("page")) : 1,
  };
}

export function productListHref(query: Partial<ProductQuery>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value && !(key === "sort" && value === "name") && !(key === "page" && value === 1)) params.set(key, String(value));
  return `/admin/products${params.size ? `?${params}` : ""}`;
}

// The same search as searchFilters, for a list that is already in the browser:
// every typed word is in the name, size or category.
export function matchItems<T extends Pick<Product, "name" | "size" | "category">>(items: T[], q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((p) => words.every((w) => [p.name, p.size, p.category].some((v) => v.toLowerCase().includes(w))));
}

// One Supabase "or" filter per typed word, so "abc 6 kg" finds the name
// "ABC Fire Extinguisher" with the size "6 kg".
export function searchFilters(q: string, columns: string[]) {
  return q
    .replace(/\*/g, " ")
    .split(" ")
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => {
      const like = word.replace(/[\\%_]/g, "\\$&"); // match these letters as typed
      const quoted = `"%${like.replace(/[\\"]/g, "\\$&")}%"`;
      return columns.map((c) => `${c}.ilike.${quoted}`).join(",");
    });
}
