"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { checkCustomer, type CustomerErrors, type CustomerInput, type CustomerMatch } from "@/lib/customer";
import { idOrNull } from "@/lib/gst";

export type CustomerResult = { ok: boolean; message: string; id?: number; errors?: CustomerErrors; matches?: CustomerMatch[] };
const failed = (message: string): CustomerResult => ({ ok: false, message });

function refresh() {
  revalidatePath("/admin/customers", "layout");
  revalidatePath("/admin/quotations", "layout");
}

// Adds a customer (id is null) or saves changes to one. A new customer who may
// already be in the list is only added when `anyway` is true.
export async function saveCustomer(id: number | null, input: CustomerInput, anyway = false): Promise<CustomerResult> {
  const { supabase } = await requireAdmin();
  if (id !== null && !idOrNull(id)) return failed("Customer not found.");
  const { errors, values } = checkCustomer(input ?? {});
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };

  if (id === null && anyway !== true) {
    const { data } = await supabase.rpc("customer_matches", { p_phone: values.phone, p_name: "", p_gstin: values.gstin });
    const matches = (data ?? []) as CustomerMatch[];
    if (matches.length) return { ...failed("This may be a customer you already have."), matches };
  }
  const { data, error } = await (id === null
    ? supabase.from("customers").insert(values)
    : supabase.from("customers").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id)
  )
    .select("id")
    .maybeSingle<{ id: number }>();
  if (error) return failed(billingMessage(error, "Could not save. Please try again."));
  if (!data) return failed("Customer not found.");
  refresh();
  return { ok: true, message: "Saved.", id: data.id };
}

// Customers you may already have, while typing. Empty when there are none, or
// when the customers database update has not been run yet.
export async function suggestCustomers(phone: string, name: string, gstin: string): Promise<CustomerMatch[]> {
  const { supabase } = await requireAdmin();
  const short = (v: unknown) => String(v ?? "").slice(0, 160);
  const { data } = await supabase.rpc("customer_matches", { p_phone: short(phone), p_name: short(name), p_gstin: short(gstin) });
  return (data ?? []) as CustomerMatch[];
}

async function link(fn: string, args: { p_id: number; p_customer_id?: number | null }): Promise<CustomerResult> {
  const { supabase } = await requireAdmin();
  if (!idOrNull(args.p_id)) return failed("Quotation not found.");
  const { data, error } = await supabase.rpc(fn, args);
  if (error?.code === "55000") return failed("This quotation already has a customer. Reload the page.");
  if (error?.code === "BL014") return failed("An advance was received for this quotation, so it needs a customer.");
  if (error) return failed(billingMessage(error, "Could not save. Please try again."));
  refresh();
  return { ok: true, message: "Saved.", id: Number(data) || undefined };
}
// An empty customer removes the link.
export async function linkQuotation(id: number, customerId: number | null) {
  return link("link_quotation", { p_id: id, p_customer_id: idOrNull(customerId) });
}
export async function customerFromQuotation(id: number) {
  return link("customer_from_quotation", { p_id: id });
}
