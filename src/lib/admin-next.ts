// The admin page to open after logging in, taken from ?next= in the address.
// Only pages of this admin panel are allowed, never another website.
export function safeNext(value: string | null | undefined) {
  return value && /^\/admin\/(dashboard|products|quotations|enquiries|users|invoices|payments|credit-notes|customers|reports)(?=[/?]|$)/.test(value)
    ? value
    : "/admin/dashboard";
}
