"use server";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireAdmin, type Enquiry } from "@/lib/admin";
import { safeNext } from "@/lib/admin-next";
import {
  deleteSetupMessage,
  editSetupMessage,
  followupSetupMessage,
  isEnquirySource,
  isEnquiryStatus,
  MISSING_COLUMN,
  NOT_PERMITTED,
  sourceSetupMessage,
  UNKNOWN_COLUMN,
} from "@/lib/enquiry-status";
import { site } from "@/lib/site";
import { notConfiguredMessage, offlineMessage, supabaseConfigured } from "@/lib/supabase/env";
import {
  createAnonClient,
  createClient,
  createServiceClient,
} from "@/lib/supabase/server";

export type FormState = { ok: boolean; message: string };

const str = (form: FormData, key: string, max = 200) => {
  const v = form.get(key);
  return (typeof v === "string" ? v : "").trim().slice(0, max);
};

async function origin() {
  return (await headers()).get("origin") ?? site.url;
}

async function sendResetEmail(email: string) {
  return createAnonClient().auth.resetPasswordForEmail(email, {
    redirectTo: `${await origin()}/admin/reset-password`,
  });
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseConfigured) return { ok: false, message: notConfiguredMessage };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: str(form, "email"),
    password: str(form, "password"),
  });
  if (isAuthRetryableFetchError(error)) return { ok: false, message: offlineMessage };
  if (error || !data.user) {
    const unconfirmed = error?.code === "email_not_confirmed";
    return {
      ok: false,
      message: unconfirmed
        ? "Please confirm your email first. Open the link we sent you."
        : "Wrong email or password.",
    };
  }
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("is_active")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) return { ok: false, message: offlineMessage };
  if (!profile?.is_active) {
    await supabase.auth.signOut();
    return {
      ok: false,
      message:
        "Your account is not active yet. Ask an admin to activate it.",
    };
  }
  redirect(safeNext(str(form, "next", 500)));
}

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseConfigured) return { ok: false, message: notConfiguredMessage };
  const password = str(form, "password");
  if (password.length < 8)
    return { ok: false, message: "Password must be at least 8 characters." };
  if (password !== str(form, "confirm"))
    return { ok: false, message: "The two passwords do not match." };

  const { error } = await createAnonClient().auth.signUp({
    email: str(form, "email"),
    password,
    options: {
      emailRedirectTo: `${await origin()}/admin/login`,
      data: {
        full_name: str(form, "full_name", 120),
        phone: str(form, "phone", 20),
      },
    },
  });
  if (isAuthRetryableFetchError(error)) return { ok: false, message: offlineMessage };
  if (error) return { ok: false, message: error.message };
  return {
    ok: true,
    message:
      "Account created. If we sent you a confirmation email, open the link in it. An admin must then activate your account before you can log in.",
  };
}

export async function forgotPassword(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  if (!supabaseConfigured) return { ok: false, message: notConfiguredMessage };
  const { error } = await sendResetEmail(str(form, "email"));
  if (isAuthRetryableFetchError(error)) return { ok: false, message: offlineMessage };
  if (error) console.error("Password reset email failed:", error.message);
  // Same answer either way, so this form cannot be used to check who has an account.
  return {
    ok: true,
    message: "If that email has an account, a reset link is on its way.",
  };
}

export async function logout() {
  if (supabaseConfigured) await (await createClient()).auth.signOut();
  redirect("/admin/login");
}

// ---- Enquiry page ---------------------------------------------------------

// Checks the fields that were sent. Returns a message when one is not valid.
function readEnquiry(form: FormData): Partial<Omit<Enquiry, "id" | "created_at">> | string {
  const fields: Partial<Omit<Enquiry, "id" | "created_at">> = {};
  const text = (key: string, max: number) =>
    str(form, key, max * 2).replace(/\r\n/g, "\n").slice(0, max);
  if (form.has("name")) {
    fields.name = text("name", 120);
    if (!fields.name) return "Please enter the customer's name.";
  }
  if (form.has("phone")) {
    fields.phone = text("phone", 20);
    if (fields.phone.length < 5) return "Please enter a valid phone number.";
  }
  if (form.has("email")) fields.email = text("email", 200) || null;
  if (form.has("service")) fields.service = text("service", 120) || null;
  if (form.has("message")) fields.message = text("message", 2000) || null;
  if (form.has("source")) {
    fields.source = str(form, "source", 20);
    if (!isEnquirySource(fields.source)) return "Please choose the enquiry source.";
  }
  if (form.has("status")) {
    fields.status = str(form, "status", 20);
    if (!isEnquiryStatus(fields.status)) return "Unknown status.";
  }
  if (form.has("notes")) fields.notes = text("notes", 4000);
  return fields;
}

// Adds an enquiry typed in by an admin, then opens its record.
export async function createEnquiry(form: FormData): Promise<FormState> {
  const { supabase } = await requireAdmin();
  for (const key of ["name", "phone", "source"]) if (!form.has(key)) form.set(key, "");
  const fields = readEnquiry(form);
  if (typeof fields === "string") return { ok: false, message: fields };

  const { data, error } = await supabase
    .from("enquiry")
    .insert(fields)
    .select("id")
    .single<{ id: number }>();
  if (error?.code === UNKNOWN_COLUMN) return { ok: false, message: sourceSetupMessage };
  if (error || !data) return { ok: false, message: "Could not save. Please try again." };
  revalidatePath("/admin/enquiries");
  revalidatePath("/admin/dashboard");
  redirect(`/admin/enquiries/${data.id}`);
}

// Saves changes to an enquiry. Only the fields sent are changed.
export async function updateEnquiry(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const id = Number(str(form, "id", 20));
  if (!Number.isInteger(id) || id <= 0)
    return { ok: false, message: "Enquiry not found." };

  const fields = readEnquiry(form);
  if (typeof fields === "string") return { ok: false, message: fields };
  const change = { ...fields, updated_at: new Date().toISOString() };

  const { data, error } = await supabase
    .from("enquiry")
    .update(change)
    .eq("id", id)
    .select("id");
  if (error && form.has("source") && [MISSING_COLUMN, UNKNOWN_COLUMN, NOT_PERMITTED].includes(error.code))
    return { ok: false, message: sourceSetupMessage };
  if (error?.code === MISSING_COLUMN) return { ok: false, message: followupSetupMessage };
  if (error?.code === NOT_PERMITTED) return { ok: false, message: editSetupMessage };
  if (error || !data?.length)
    return { ok: false, message: "Could not save. Please try again." };
  revalidatePath("/admin/enquiries");
  revalidatePath(`/admin/enquiries/${id}`);
  revalidatePath("/admin/dashboard");
  return { ok: true, message: "Saved." };
}

// Permanent. The page asks for confirmation before calling this.
export async function deleteEnquiry(id: number): Promise<FormState> {
  const { supabase } = await requireAdmin();
  if (!Number.isInteger(id) || id <= 0)
    return { ok: false, message: "Enquiry not found." };

  const { data, error } = await supabase
    .from("enquiry")
    .delete()
    .eq("id", id)
    .select("id");
  if (error?.code === NOT_PERMITTED) return { ok: false, message: deleteSetupMessage };
  if (error) return { ok: false, message: "Could not delete. Please try again." };
  if (!data?.length)
    return { ok: false, message: "Nothing was deleted. This enquiry may already be gone." };
  revalidatePath("/admin/enquiries");
  revalidatePath(`/admin/enquiries/${id}`);
  revalidatePath("/admin/dashboard");
  redirect(`/admin/enquiries?deleted=${id}`);
}

// ---- Users page -----------------------------------------------------------

export async function updateUser(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: str(form, "full_name", 120),
      phone: str(form, "phone", 20),
    })
    .eq("id", str(form, "id"));
  if (error) return { ok: false, message: "Could not save. Please try again." };
  revalidatePath("/admin/users");
  return { ok: true, message: "Saved." };
}

export async function setUserActive(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const { supabase, profile } = await requireAdmin();
  const id = str(form, "id");
  const active = str(form, "active") === "true";
  if (id === profile.id)
    return { ok: false, message: "You cannot deactivate your own account." };
  const { error } = await supabase
    .from("profiles")
    .update({ is_active: active })
    .eq("id", id);
  if (error) return { ok: false, message: "Could not update. Please try again." };
  revalidatePath("/admin/users");
  return { ok: true, message: active ? "User activated." : "User deactivated." };
}

// Sets a new password for a user straight away. No email is sent.
export async function setUserPassword(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  const raw = form.get("password");
  const password = typeof raw === "string" ? raw : "";
  if (password.length < 8 || password.length > 72)
    return { ok: false, message: "Use 8 to 72 characters." };
  if (password !== form.get("confirm"))
    return { ok: false, message: "The two passwords do not match." };

  const { data: target } = await supabase
    .from("profiles")
    .select("id, email")
    .eq("id", id)
    .maybeSingle();
  if (!target) return { ok: false, message: "User not found." };

  const service = createServiceClient();
  if (!service)
    return {
      ok: false,
      message:
        "Password changes are not set up yet. Add SUPABASE_SERVICE_ROLE_KEY (the Supabase secret key) to .env and restart the site.",
    };
  const { error } = await service.auth.admin.updateUserById(target.id, { password });
  if (error)
    return { ok: false, message: `Could not change the password: ${error.message}` };
  return {
    ok: true,
    message: `Password updated for ${target.email}. Share it with them privately.`,
  };
}
