"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import {
  checkProduct,
  NO_COLUMN,
  NO_PRODUCTS_TABLE,
  productsSetupMessage,
  usedMessage,
  wholesaleSetupMessage,
  type ProductErrors,
  type ProductInput,
} from "@/lib/product";

export type ProductResult = { ok: boolean; message: string; id?: number; errors?: ProductErrors };

const DUPLICATE = "23505";
const IN_USE = "23503";
const failed = (message: string): ProductResult => ({ ok: false, message });
const badId = (id: unknown) => !Number.isSafeInteger(id) || (id as number) <= 0;

function refresh(id?: number) {
  revalidatePath("/admin/products");
  if (id) revalidatePath(`/admin/products/${id}`, "layout"); // the item and its edit page
}

// Adds an item (id is null) or saves changes to one.
export async function saveProduct(id: number | null, input: ProductInput): Promise<ProductResult> {
  const { supabase } = await requireAdmin();
  if (id !== null && badId(id)) return failed("Item not found.");
  const { errors, values } = checkProduct(input ?? {});
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };

  const { data, error } = await (id === null
    ? supabase.from("products").insert(values)
    : supabase.from("products").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id)
  )
    .select("id")
    .maybeSingle<{ id: number }>();
  if (error?.code === DUPLICATE)
    return {
      ...failed("This item is already in the list."),
      errors: { name: "An item with this type, category, name and size already exists." },
    };
  if (error && NO_PRODUCTS_TABLE.includes(error.code)) return failed(productsSetupMessage);
  if (error?.code === NO_COLUMN) return failed(wholesaleSetupMessage);
  if (error) return failed("Could not save. Please try again.");
  if (!data) return failed("Item not found. It may have been deleted.");
  refresh(data.id);
  return { ok: true, message: "Saved.", id: data.id };
}

export async function setProductActive(id: number, active: boolean): Promise<ProductResult> {
  const { supabase } = await requireAdmin();
  if (badId(id)) return failed("Item not found.");
  const { data, error } = await supabase
    .from("products")
    .update({ is_active: active === true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) return failed("Could not update. Please try again.");
  refresh(id);
  return { ok: true, message: active ? "Item activated." : "Item deactivated." };
}

// Permanent. The page asks for confirmation first. The database also refuses
// to delete an item that a quotation uses.
export async function deleteProduct(id: number): Promise<ProductResult> {
  const { supabase } = await requireAdmin();
  if (badId(id)) return failed("Item not found.");
  const { data, error } = await supabase.from("products").delete().eq("id", id).select("id");
  if (error?.code === IN_USE) return failed(usedMessage);
  if (error) return failed("Could not delete. Please try again.");
  if (!data?.length) return failed("Nothing was deleted. This item may already be gone.");
  refresh(id);
  redirect("/admin/products?deleted=1");
}
