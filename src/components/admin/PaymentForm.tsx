"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { savePayment, saveRefund, type PaymentResult } from "@/app/admin/payment-actions";
import type { PaymentTarget } from "@/lib/billing-data";
import { rupees, today } from "@/lib/gst";
import { formatRupees, fromPaise } from "@/lib/money";
import { checkPayment, METHODS, methodOf, tooMuch, type PaymentErrors, type PaymentField, type PaymentInput } from "@/lib/payment";
import { useUnsavedWarning } from "./useUnsavedWarning";

// Next.js keeps a page's state after leaving it; come back to a fresh form.
export default function PaymentForm({ target }: { target: PaymentTarget }) {
  const [round, setRound] = useState(0);
  useEffect(() => () => setRound((n) => n + 1), []);
  return <Form key={`${round}-${target.open}`} target={target} />;
}

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

function Form({ target }: { target: PaymentTarget }) {
  const uid = useId();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const key = useRef(""); // the same for every try of this form, so it is saved only once
  const [fields, setFields] = useState<PaymentInput>({ amount: fromPaise(target.open).replace(/\.00$/, ""), payment_date: today(), method: "cash", reference: "", note: "" });
  const [errors, setErrors] = useState<PaymentErrors>({});
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  useUnsavedWarning(dirty);

  const advance = Boolean(target.quotation);
  const { refund } = target;
  const back = advance ? `/admin/quotations/${target.quotation}` : `/admin/invoices/${target.invoice}`;
  const set = (name: PaymentField, value: string) => {
    setDirty(true);
    setMessage("");
    setErrors((e) => ({ ...e, [name]: undefined, ...(name === "method" && { reference: undefined }) }));
    setFields((f) => ({ ...f, [name]: value }));
  };

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving.current) return;
    const show = (found: PaymentErrors) => {
      setErrors(found);
      const boxes = [...(form.current?.elements ?? [])] as HTMLInputElement[];
      boxes.find((b) => found[b.name as PaymentField])?.focus();
    };
    const found = checkPayment(fields, target.open).errors;
    if (refund && found.amount === tooMuch(target.open)) found.amount = `At most ${formatRupees(target.open)} can be refunded.`;
    if (refund && found.method) found.method = "Choose how it was refunded.";
    show(found);
    if (Object.keys(found).length) return setMessage("Please check the marked fields.");
    key.current ||= newKey();
    saving.current = true;
    startTransition(async () => {
      const result: PaymentResult = await (refund ? saveRefund(target.invoice ?? 0, key.current, fields) : savePayment({ invoice: target.invoice, quotation: target.quotation }, key.current, fields))
        .catch(() => ({ ok: false, message: "No answer from the server. Press Save again: it is never saved twice." }));
      if (result.ok) {
        setDirty(false);
        return router.replace(refund ? back : `/admin/payments/${result.id}?saved=1`);
      }
      saving.current = false;
      setMessage(result.message);
      show(result.errors ?? {});
    });
  }

  const box = (name: PaymentField, label: string, render: (p: object) => React.ReactNode, hint?: string, wide = false) => (
    <div className={`field${wide ? " wide" : ""}`}>
      <label htmlFor={uid + name}>{label}</label>
      {render({
        id: uid + name, name, value: fields[name], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(name, e.target.value),
        "aria-invalid": errors[name] ? true : undefined, "aria-describedby": errors[name] || hint ? `${uid + name}-note` : undefined,
      })}
      {(errors[name] || hint) && <p id={`${uid + name}-note`} className={errors[name] ? "adm-field-err" : "adm-field-hint"}>{errors[name] || hint}</p>}
    </div>
  );

  return (
    <form ref={form} onSubmit={onSubmit} noValidate className="q-form r-form adm-touch">
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>{refund ? "Refund for" : advance ? "Advance for quotation" : "Payment for"} {target.label}</h3>
        <p className="adm-form-hint">{target.customer}</p>
        <dl className="q-sums r-sums">
          <div><dt>{advance ? "Quotation total" : "Invoice total"}</dt><dd>{rupees(target.total)}</dd></div>
          {Boolean(target.credited) && <div><dt>Credit notes</dt><dd>- {rupees(target.credited ?? 0)}</dd></div>}
          <div><dt>{advance ? "Advance received" : "Paid"}</dt><dd>{rupees(target.paid)}</dd></div>
          {target.held > 0 && <div><dt>Cheque pending</dt><dd>{rupees(target.held)}</dd></div>}
          <div><dt><strong>{refund ? "To be refunded" : "Can still be paid"}</strong></dt><dd><strong>{formatRupees(target.open)}</strong></dd></div>
        </dl>
        <div className="adm-fields">
          {box("amount", refund ? "Amount refunded (₹)" : "Amount received (₹)", (p) => <input type="text" inputMode="decimal" autoComplete="off" maxLength={16} {...p} />,
            refund ? "The full amount is filled in. Change it if you gave back only a part." : advance ? "The full amount is filled in. Change it to the advance you received." : "The full balance is filled in. Change it for a part payment.")}
          {box("payment_date", refund ? "Date refunded" : "Date received", (p) => <input type="date" max={today()} {...p} />)}
          {box("method", refund ? "Refunded by" : "Paid by", (p) => <select {...p}>{METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>,
            fields.method === "cheque" && !refund ? "The balance goes down only when you mark the cheque as cleared." : undefined)}
          {box("reference", methodOf(fields.method).reference, (p) => <input type="text" autoComplete="off" maxLength={60} {...p} />)}
          {box("note", "Internal note (optional)", (p) => <textarea rows={2} maxLength={1000} {...p}></textarea>, "The customer never sees this.", true)}
        </div>
      </div></section>
      <div className="q-bar">
        <p role="status">{message}</p>
        <Link href={back} className="btn btn-plain">Cancel</Link>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : refund ? "Save refund" : advance ? "Save advance" : "Save payment"}</button>
      </div>
    </form>
  );
}
