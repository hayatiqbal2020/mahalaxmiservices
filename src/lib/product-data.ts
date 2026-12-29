import "server-only";
import { requireAdmin } from "./admin";
import { fromPaise, toPaise } from "./money";
import { NO_PRODUCTS_TABLE, productsSetupMessage, type Product, type ProductInput } from "./product";

// One item for the view, edit and duplicate pages.
export async function getProduct(id: unknown): Promise<{ product: Product | null; message: string }> {
  const { supabase } = await requireAdmin();
  if (typeof id !== "string" || !/^[1-9]\d{0,14}$/.test(id)) return { product: null, message: "Item not found." };
  const { data, error } = await supabase.from("products").select("*").eq("id", Number(id)).maybeSingle<Product>();
  if (error)
    return { product: null, message: NO_PRODUCTS_TABLE.includes(error.code) ? productsSetupMessage : "Could not load this item." };
  return { product: data, message: data ? "" : "Item not found." };
}

// A saved item as text for the form's boxes.
export function toInput(p: Product): ProductInput {
  return {
    type: p.type,
    category: p.category,
    name: p.name,
    size: p.size,
    unit: p.unit,
    hsn_sac: p.hsn_sac ?? "",
    default_rate: fromPaise(toPaise(p.default_rate) ?? 0),
    wholesale_price: p.wholesale_price == null ? "" : fromPaise(toPaise(p.wholesale_price) ?? 0),
    gst_percent: p.gst_percent === null ? "" : String(p.gst_percent),
    description: p.description ?? "",
  };
}
