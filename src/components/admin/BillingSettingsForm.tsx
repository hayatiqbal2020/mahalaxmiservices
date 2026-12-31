"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveBillingSettings, type BillingResult } from "@/app/admin/billing-actions";
import { checkBillingSettings, GST_TYPES, gstType, invoiceNumber, type BillingField, type BillingInput } from "@/lib/invoice";
import { useUnsavedWarning } from "./useUnsavedWarning";

type Props = {
  start: BillingInput; // first_number holds the next number
  fy: string;
  started: boolean; // an invoice of this year is already issued
  business: { gstin: string; state: string };
};

// Next.js keeps a page's state after leaving it; come back to a fresh form.
export default function BillingSettingsForm(props: Props) {
  const [round, setRound] = useState(0);
  useEffect(() => () => setRound((n) => n + 1), []);
  return <Form key={round} {...props} />;
}

function Form({ start, fy, started, business }: Props) {
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const [fields, setFields] = useState(start);
  const [saved, setSaved] = useState(start.first_number);
  const [errors, setErrors] = useState<NonNullable<BillingResult["errors"]>>({});
  const [message, setMessage] = useState({ ok: false, text: "" });
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  useUnsavedWarning(dirty);

  const type = gstType(fields.gst_type);
  const next = /^\d{1,6}$/.test(fields.first_number.trim()) ? invoiceNumber(fy, Number(fields.first_number)) : "";
  const set = (name: BillingField, value: string) => { setDirty(true); setMessage({ ok: false, text: "" }); setFields((f) => ({ ...f, [name]: value })); };

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving.current) return;
    const show = (found: NonNullable<BillingResult["errors"]>) => {
      setErrors(found);
      const boxes = [...(form.current?.elements ?? [])] as HTMLInputElement[];
      boxes.find((b) => found[b.name as BillingField])?.focus();
    };
    const number = fields.first_number.trim();
    const found = checkBillingSettings(fields, business).errors;
    if (!number) found.first_number = "Enter the number to use for the first invoice.";
    show(found);
    if (Object.keys(found).length) return setMessage({ ok: false, text: "Please check the marked fields." });
    // The number is only sent when it was changed.
    const input = { ...fields, first_number: started || number === saved ? "" : number };
    saving.current = true;
    startTransition(async () => {
      const result: BillingResult = await saveBillingSettings(input).catch(() => ({ ok: false, message: "Something went wrong. Please try again." }));
      saving.current = false;
      setMessage({ ok: result.ok, text: result.message });
      show(result.errors ?? {});
      if (!result.ok) return;
      setDirty(false);
      setSaved(number);
    });
  }

  const box = (name: BillingField, label: string, render: (p: object) => React.ReactNode, hint?: React.ReactNode, wide = false) => (
    <div className={`field${wide ? " wide" : ""}`}>
      <label htmlFor={uid + name}>{label}</label>
      {render({
        id: uid + name, name, value: fields[name], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(name, e.target.value),
        "aria-invalid": errors[name] ? true : undefined, "aria-describedby": errors[name] || hint ? `${uid + name}-note` : undefined,
      })}
      {(errors[name] || hint) && <p id={`${uid + name}-note`} className={errors[name] ? "adm-field-err" : "adm-field-hint"}>{errors[name] || hint}</p>}
    </div>
  );
  const number = (attrs: object = {}) => function NumberBox(p: object) { return <input type="text" inputMode="numeric" autoComplete="off" maxLength={12} {...attrs} {...p} />; };

  return (
    <form ref={form} onSubmit={onSubmit} noValidate className="q-form adm-touch">
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>GST</h3>
        <p className="adm-form-hint">Used for new invoices only. Invoices you already issued never change.</p>
        <div className="adm-fields">
          {box("gst_type", "GST type", (p) => <select {...p}>{GST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>,
            type.value === "regular" ? "Invoices are titled TAX INVOICE, with CGST and SGST, or IGST for another state."
              : type.value === "composition" ? `Invoices are titled BILL OF SUPPLY, with no GST. They say: “${type.note}”.`
              : "Invoices are titled INVOICE, with no GST and no GSTIN.")}
          <div className="field">
            <span className="c-label">Your GSTIN and state</span>
            <p className="c-fixed">{business.gstin || "No GSTIN"} · {business.state || "No state"}</p>
            <p className="adm-field-hint">Your name, address, bank, UPI and signature come from <Link href="/admin/quotations/settings">Quotation settings</Link>.</p>
          </div>
        </div>
      </div></section>
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>Invoice numbers, 20{fy}</h3>
        <p className="adm-form-hint">Numbers start again on 1 April. An invoice gets its number when you issue it.</p>
        <div className="adm-fields">
          {box("first_number", started ? "Next number" : "First number to use", number({ readOnly: started, maxLength: 6 }),
            started ? `The next invoice is ${next}. This can no longer change, because an invoice is already issued this year.`
              : `${next ? `Your first invoice will be ${next}. ` : ""}If you already made invoices this year, enter the number after your last one. You can change this until you issue the first invoice.`)}
        </div>
      </div></section>
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>New invoices</h3>
        <p className="adm-form-hint">Filled in for you each time. You can still change them on an invoice.</p>
        <div className="adm-fields">
          {box("due_days", "Payment due after (days)", number({ maxLength: 3 }), "0 means due on the invoice date.")}
          <div></div>
          {type.value === "regular" && <>
            {box("transport_hsn", "HSN/SAC for transport (optional)", number(), "Ask your accountant which code to use.")}
            {box("fitting_hsn", "HSN/SAC for fitting / installation (optional)", number(), "Ask your accountant which code to use.")}
          </>}
          {box("terms", "Terms and conditions (optional)", (p) => <textarea rows={6} maxLength={4000} {...p}></textarea>, undefined, true)}
        </div>
      </div></section>
      <div className="q-bar">
        <p role="status" className={message.ok ? "ok" : undefined}>{message.text}</p>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
      </div>
    </form>
  );
}
