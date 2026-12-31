"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { stateOfGstin, STATES, type CalcInput, type calculate, type DocumentErrors, type DocumentField, type ItemInput } from "@/lib/gst";
import { formatRupees } from "@/lib/money";
import { PRODUCT_UNITS } from "@/lib/product";
import { Icon } from "./AdminShell";
import CustomerSuggest, { type LinkedCustomer } from "./CustomerSuggest";
import ItemPicker, { useItems } from "./ItemPicker";
import { useUnsavedWarning } from "./useUnsavedWarning";

// The form that quotations and invoices share: customer, items, charges, terms
// and live totals. What only one of them has is passed in.
type Line = ItemInput & { key: number };
export type DocumentInput = Record<DocumentField, string> & { customer_id?: number | null; items: ItemInput[] };
export type TextKey<T> = { [K in keyof T]-?: T[K] extends string ? K : never }[keyof T] & string;
type Name<T> = DocumentField | TextKey<T>;
type Box = { id: string; name: string; value: string; "aria-invalid"?: true; "aria-describedby"?: string };
type Options = { wide?: boolean; hint?: string };
type InputAttrs = React.InputHTMLAttributes<HTMLInputElement>;
export type DocumentParts<T> = {
  fields: T;
  change: (next: (fields: T) => Partial<T>) => void;
  box: (name: string, label: string, value: string, render: (p: Box) => React.ReactNode, opts?: Options) => React.ReactNode;
  field: (name: TextKey<T>, label: string, attrs?: InputAttrs, opts?: Options) => React.ReactNode;
};

type Props<T extends DocumentInput> = {
  id: number | null;
  start: T;
  customer?: LinkedCustomer | null;
  home: string; // the list page; a saved document is at home/12
  word: "quotation" | "invoice";
  gstOn: boolean;
  hsnNeeded?: boolean; // an HSN/SAC box on every line and charge
  gstNeeded: string; // under an empty GST % box
  stateField: TextKey<T>;
  stateLabel: string;
  termsHint: string;
  intro: (doc: DocumentParts<T>) => React.ReactNode;
  details: (doc: DocumentParts<T>) => React.ReactNode; // the last boxes of the first card
  follow?: (name: string, value: string, fields: T) => Partial<T>; // other boxes that change along
  // The same checks and sums as on the server, for live totals and messages.
  check: (input: T) => { errors: DocumentErrors; totals: ReturnType<typeof calculate>; taxType: CalcInput["taxType"] };
  save: (input: T) => Promise<{ ok: boolean; message: string; id?: number }>;
};

const CUSTOM: ItemInput = { product_id: null, name: "", size: "", description: "", unit: "Nos", hsn_sac: "", quantity: "1", rate: "", gst_percent: "" };

// Next.js keeps a page's state after leaving it; come back to a fresh form.
// `check` must stay the same function while the form is open.
export default function DocumentForm<T extends DocumentInput>(props: Props<T>) {
  const [round, setRound] = useState(0);
  useEffect(() => () => setRound((n) => n + 1), []);
  return <Form key={round} {...props} />;
}

function Form<T extends DocumentInput>({
  id, start, customer: linked = null, home, word, gstOn, hsnNeeded = false, gstNeeded, stateField, stateLabel, termsHint, intro, details, follow, check, save,
}: Props<T>) {
  const [customer, setCustomer] = useState(linked);
  const router = useRouter();
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const nextKey = useRef(start.items.length);
  const saving = useRef(false);
  const [fields, setFields] = useState(start);
  const [lines, setLines] = useState<Line[]>(() => start.items.map((item, key) => ({ ...item, key })));
  const [picking, setPicking] = useState(false);
  const items = useItems();
  const [tried, setTried] = useState(false); // show messages only after pressing Save
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  useUnsavedWarning(dirty);

  const input = useMemo<T>(
    () => ({ ...fields, customer_id: customer?.id ?? null, items: lines.map((line) => { const { key, ...item } = line; void key; return item; }) }),
    [fields, customer, lines],
  );
  const { errors: found, totals, taxType } = useMemo(() => check(input), [check, input]);
  const errors = tried ? found : {};
  const hsnBox = { inputMode: "numeric" as const, maxLength: 12 };
  const hsnHint = (hsn: string) => (hsnNeeded && !hsn.trim() ? gstNeeded : undefined);

  function change(next: (fields: T) => Partial<T>) {
    setDirty(true);
    setFields((f) => ({ ...f, ...next(f) }));
  }
  function set(name: Name<T>, value: string) {
    change((f) => ({
      [name]: value,
      // A full GSTIN tells the state.
      ...(name === "customer_gstin" && value.trim().length === 15 && { [stateField]: stateOfGstin(value) ?? f[stateField] }),
      ...follow?.(name, value, f),
    }) as Partial<T>);
  }
  function setLine(key: number, change: Partial<ItemInput>) {
    setDirty(true);
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  }
  function addLine(item: ItemInput) {
    const key = nextKey.current++;
    const index = lines.length;
    flushSync(() => {
      setDirty(true);
      setPicking(false);
      setLines((all) => [...all, { ...item, key }]);
    });
    form.current?.querySelector<HTMLInputElement>(`[name="items.${index}.${item.name ? "quantity" : "name"}"]`)?.focus();
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving.current) return;
    setMessage("");
    if (Object.keys(found).length) {
      flushSync(() => setTried(true));
      form.current?.querySelector<HTMLElement>("[aria-invalid=true], .q-items-err")?.focus();
      return;
    }
    saving.current = true;
    startTransition(async () => {
      const result = await save(input).catch(() => ({ ok: false, message: "Something went wrong. Please try again.", id: undefined }));
      saving.current = false;
      if (!result.ok) return setMessage(result.message);
      setDirty(false);
      router.push(`${home}/${result.id}`);
    });
  }

  // Label, box and message for one field. `name` is also the key of its error.
  const box = (name: string, label: string, value: string, render: (p: Box) => React.ReactNode, opts: Options = {}) => {
    const note = errors[name] ?? opts.hint;
    return (
      <div className={`field${opts.wide ? " wide" : ""}`}>
        <label htmlFor={uid + name}>{label}</label>
        {render({ id: uid + name, name, value, "aria-invalid": errors[name] ? true : undefined, "aria-describedby": note ? `${uid + name}-note` : undefined })}
        {note && <p id={`${uid + name}-note`} className={errors[name] ? "adm-field-err" : "adm-field-hint"}>{note}</p>}
      </div>
    );
  };
  const field = (name: Name<T>, label: string, attrs: InputAttrs = {}, opts: Options = {}) =>
    box(name, label, fields[name] as string, (p) => <input type="text" autoComplete="off" {...attrs} {...p} onChange={(e) => set(name, e.target.value)} />, opts);
  const area = (name: Name<T>, label: string, max: number, opts = {}) =>
    box(name, label, fields[name] as string, (p) => <textarea rows={3} maxLength={max} {...p} onChange={(e) => set(name, e.target.value)}></textarea>, { wide: true, ...opts });
  const decimal = { inputMode: "decimal" as const };

  const doc: DocumentParts<T> = { fields, change, box, field };

  const row = (label: string, value: number, minus = false) => <div><dt>{label}</dt><dd>{minus ? "- " : ""}{formatRupees(value)}</dd></div>;

  return (
    <>
      <form ref={form} onSubmit={onSubmit} noValidate className="q-form adm-touch">
        <section className="adm-card adm-form">
          <div className="adm-form-body">
            <h3>Customer</h3>
            <p className="adm-form-hint">
              {intro(doc)}
            </p>
            <div className="adm-fields">
              {field("customer_name", "Customer name", { maxLength: 120 })}
              {field("phone", word === "invoice" ? "Phone (optional)" : "Phone", { type: "tel", inputMode: "tel", maxLength: 20 })}
              <CustomerSuggest
                name={fields.customer_name} phone={fields.phone} gstin={fields.customer_gstin} linked={customer}
                onRemove={() => { setDirty(true); setCustomer(null); }}
                onPick={(c) => {
                  setCustomer(c);
                  // Details the customer record does not have stay as typed.
                  change((f) => ({
                    customer_name: c.name, company: c.company || f.company, phone: c.phone || f.phone, email: c.email || f.email,
                    billing_address: c.billing_address || f.billing_address, site_address: c.site_address || f.site_address,
                    [stateField]: c.state, customer_gstin: c.gstin || f.customer_gstin,
                  }) as Partial<T>);
                }}
              />
              {field("company", "Company (optional)", { maxLength: 160 })}
              {field("email", "Email (optional)", { type: "email", inputMode: "email", maxLength: 200 })}
              {area("billing_address", "Billing address (optional)", 500)}
              {area("site_address", "Site address, if different (optional)", 500)}
              {box(stateField, stateLabel, fields[stateField] as string, (p) => (
                <select {...p} onChange={(e) => set(stateField, e.target.value)}>
                  <option value="">Select</option>
                  {STATES.map((s) => <option key={s}>{s}</option>)}
                </select>
              ), gstOn ? { hint: taxType === "igst" ? "Another state: IGST applies." : "Same state as yours: CGST and SGST apply." } : {})}
              {field("customer_gstin", "Customer GSTIN (optional)", { maxLength: 20, autoCapitalize: "characters" })}
              {details(doc)}
            </div>
          </div>
        </section>

        <section className="adm-card adm-form">
          <div className="adm-form-body">
            <h3>Items</h3>
            <p className="adm-form-hint">Changes to an item here stay on this {word}. Your Products &amp; Services list is not changed.</p>
            {lines.length > 0 && (
              <div className={`q-items${gstOn ? "" : " no-gst"}`}>
                <div className="q-items-head" aria-hidden="true"><span>Item</span><span>Qty</span><span>Unit</span><span>Rate (₹)</span>{gstOn && <span>GST %</span>}<span className="num">{gstOn ? "With GST" : "Amount"}</span><span></span></div>
                {lines.map((l, i) => {
                  const at = (k: string) => `items.${i}.${k}`;
                  const cell = (k: "name" | "size" | "hsn_sac" | "quantity" | "rate" | "gst_percent", label: string, attrs: InputAttrs = {}, hint?: string) =>
                    box(at(k), label, l[k], (p) => <input type="text" autoComplete="off" {...attrs} {...p} onChange={(e) => setLine(l.key, { [k]: e.target.value })} />, { hint });
                  const custom = l.product_id === null;
                  return (
                    <div className="q-item" key={l.key} role="group" aria-label={`Item ${i + 1}`}>
                      <div className="q-name">
                        {custom ? (
                          <>
                            {cell("name", "Name", { maxLength: 160 })}
                            <div className="q-two">{cell("size", "Size (optional)", { maxLength: 40 })}{cell("hsn_sac", hsnNeeded ? "HSN/SAC" : "HSN/SAC (optional)", hsnBox, hsnHint(l.hsn_sac))}</div>
                          </>
                        ) : (
                          <>
                            <p><strong>{l.name}</strong> {l.size}{!hsnNeeded && l.hsn_sac && <small>HSN/SAC {l.hsn_sac}</small>}</p>
                            {hsnNeeded && cell("hsn_sac", "HSN/SAC", hsnBox, hsnHint(l.hsn_sac))}
                          </>
                        )}
                        {box(at("description"), "Description (optional)", l.description, (p) => <textarea rows={2} maxLength={1000} {...p} onChange={(e) => setLine(l.key, { description: e.target.value })}></textarea>)}
                      </div>
                      <div className="q-qty">{cell("quantity", "Quantity", decimal)}</div>
                      <div className="q-unit">
                        {box(at("unit"), "Unit", l.unit, (p) => custom ? (
                          <select {...p} onChange={(e) => setLine(l.key, { unit: e.target.value })}>{PRODUCT_UNITS.map((u) => <option key={u}>{u}</option>)}</select>
                        ) : <input type="text" {...p} readOnly />)}
                      </div>
                      <div className="q-rate">{cell("rate", "Rate (₹)", decimal)}</div>
                      {gstOn && <div className="q-gst">{cell("gst_percent", "GST %", decimal, l.gst_percent.trim() ? undefined : gstNeeded)}</div>}
                      <div className="q-amount"><span>{gstOn ? "Amount with GST" : "Amount"}</span><b>{formatRupees(totals.lines[i]?.total ?? 0)}</b>{gstOn && <small>GST {formatRupees(totals.lines[i]?.tax ?? 0)}</small>}</div>
                      <button type="button" className="adm-act warn q-remove" aria-label={`Remove item ${i + 1}`} title="Remove" onClick={() => { setDirty(true); setLines((all) => all.filter((x) => x.key !== l.key)); }}><Icon name="trash" size={15} /></button>
                    </div>
                  );
                })}
              </div>
            )}
            {errors.items && <p className="adm-field-err q-items-err" tabIndex={-1}>{errors.items}</p>}
            <div className="adm-actions q-add">
              <button type="button" className="btn btn-primary" onClick={() => setPicking(true)}><Icon name="plus" size={14} />Add item</button>
              <button type="button" className="btn btn-plain" onClick={() => addLine(CUSTOM)}>Custom item</button>
            </div>
          </div>
        </section>

        <section className="adm-card adm-form">
          <div className="adm-form-body">
            <h3>Charges and discount</h3>
            <p className="adm-form-hint">Leave empty what does not apply. The discount comes off the items before GST.</p>
            <div className="adm-fields">
              <div className="q-two">
                {box("discount_type", "Discount type", fields.discount_type, (p) => (
                  <select {...p} onChange={(e) => set("discount_type", e.target.value)}><option value="percent">Percentage (%)</option><option value="fixed">Amount (₹)</option></select>
                ))}
                {field("discount_value", fields.discount_type === "fixed" ? "Discount (₹)" : "Discount (%)", decimal)}
              </div>
              <div></div>
              {(["transport", "fitting"] as const).map((k) => (
                <div className={hsnNeeded ? "q-three" : "q-two"} key={k}>
                  {field(`${k}_amount` as TextKey<T>, k === "transport" ? "Transport (₹)" : hsnNeeded ? "Fitting (₹)" : "Fitting / installation (₹)", decimal)}
                  {gstOn && field(`${k}_gst` as TextKey<T>, "GST %", decimal, Number(fields[`${k}_amount`]) > 0 && !fields[`${k}_gst`].trim() ? { hint: gstNeeded } : {})}
                  {hsnNeeded && field(`${k}_hsn` as TextKey<T>, "HSN/SAC", hsnBox, Number(fields[`${k}_amount`]) > 0 ? { hint: hsnHint(String((fields as Record<string, unknown>)[`${k}_hsn`] ?? "")) } : {})}
                </div>
              ))}
            </div>
            <dl className="q-sums" aria-live="polite">
              {row(gstOn ? "Items before GST" : "Subtotal", totals.subtotal)}
              {totals.discount > 0 && row("Discount", totals.discount, true)}
              {totals.taxable !== totals.subtotal && row(gstOn ? "Taxable amount" : "After discount and charges", totals.taxable)}
              {taxType === "cgst_sgst" && <>{row("CGST", totals.cgst)}{row("SGST", totals.sgst)}</>}
              {taxType === "igst" && row("IGST", totals.igst)}
              {totals.roundOff !== 0 && row("Round-off", totals.roundOff)}
            </dl>
          </div>
        </section>

        <section className="adm-card adm-form">
          <div className="adm-form-body">
            <h3>Terms</h3>
            <p className="adm-form-hint">{termsHint}</p>
            <div className="adm-fields">
              {area("terms", "Terms and conditions (optional)", 4000)}
              {area("internal_notes", "Internal notes (optional)", 4000, { hint: "Only for you. Never shown on the PDF or the customer link." })}
            </div>
          </div>
        </section>

        <div className="q-bar">
          {(message || Object.keys(errors).length > 0) && <p role="alert">{message || "Please check the marked fields."}</p>}
          <div><small>Grand total</small><strong>{formatRupees(totals.grand)}</strong></div>
          <Link href={id ? `${home}/${id}` : home} className="btn btn-plain">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button>
        </div>
      </form>
      {picking && <ItemPicker {...items} onPick={addLine} onClose={() => setPicking(false)} />}
    </>
  );
}
