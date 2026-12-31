import { isEmail, isGstin, oneLine, STATES, text, waNumber } from "./gst.ts";

// Customers: the checks shared by the form in the browser and the server.
export const CUSTOMER_LIMITS = {
  name: 120, company: 160, phone: 20, email: 200, billing_address: 500, site_address: 500, state: 60, gstin: 15,
} as const;
export type CustomerKey = keyof typeof CUSTOMER_LIMITS;
export const CUSTOMER_KEYS = Object.keys(CUSTOMER_LIMITS) as CustomerKey[];
export type CustomerInput = Record<CustomerKey, string>;
export type CustomerErrors = Partial<Record<CustomerKey, string>>;
export type Customer = CustomerInput & { id: number; created_at: string; updated_at: string };
// A customer who may be the same person, and why.
export type CustomerMatch = CustomerInput & { id: number; reason: string };

export function checkCustomer(input: Partial<Record<CustomerKey, unknown>>) {
  const values = Object.fromEntries(
    CUSTOMER_KEYS.map((k) => [k, k.endsWith("_address") ? text(input[k]) : oneLine(input[k])]),
  ) as CustomerInput;
  values.gstin = values.gstin.replace(/\s/g, "").toUpperCase();
  const errors: CustomerErrors = {};
  for (const k of CUSTOMER_KEYS)
    if (values[k].length > CUSTOMER_LIMITS[k]) errors[k] = `Use ${CUSTOMER_LIMITS[k]} characters or fewer.`;
  if (!values.name) errors.name = "Enter the customer's name.";
  if (values.phone && !waNumber(values.phone)) errors.phone = "Enter a phone number with at least 10 digits.";
  if (values.email && !isEmail(values.email)) errors.email = "Enter a valid email address.";
  if (!STATES.includes(values.state)) errors.state = "Choose the customer's state.";
  if (values.gstin && !isGstin(values.gstin)) errors.gstin = "This GSTIN is not correct. Please check it.";
  return { errors, values };
}

export function customerListHref(query: { q?: string; page?: number }) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `/admin/customers${params.size ? `?${params}` : ""}`;
}
