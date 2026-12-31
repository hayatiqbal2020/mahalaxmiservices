"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { today } from "@/lib/gst";
import { checkBillingSettings, financialYear, type BillingField, type BillingInput } from "@/lib/invoice";
import { getSettings } from "@/lib/quotation-data";

export type BillingResult = { ok: boolean; message: string; errors?: Partial<Record<BillingField, string>> };

export async function saveBillingSettings(input: BillingInput): Promise<BillingResult> {
  const { supabase } = await requireAdmin();
  const { settings, message } = await getSettings();
  if (!settings) return { ok: false, message };
  const { errors, values, first } = checkBillingSettings(input ?? {}, settings);
  if (Object.keys(errors).length) return { ok: false, message: "Please check the marked fields.", errors };

  if (first !== null) {
    const { error } = await supabase.rpc("set_first_invoice_number", { p_fy: financialYear(today()), p_first: first });
    if (error?.code === "55000")
      return { ok: false, message: "Please check the marked fields.", errors: { first_number: "An invoice was already issued this year, so this can no longer change." } };
    if (error) return { ok: false, message: billingMessage(error, "Could not save. Please try again.") };
  }
  const { error } = await supabase.rpc("save_billing_settings", { p: values });
  if (error) return { ok: false, message: billingMessage(error, "Could not save. Please try again.") };
  revalidatePath("/admin/invoices", "layout");
  return { ok: true, message: "Settings saved. New invoices will use them." };
}
