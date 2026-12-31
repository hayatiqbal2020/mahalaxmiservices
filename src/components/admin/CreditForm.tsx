"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveCreditNote, type CreditResult } from "@/app/admin/credit-actions";
import { byQuantity, checkCredit, CREDIT_KINDS, type CreditErrors, type CreditInput, type CreditLine } from "@/lib/credit";
import { plain, rupees, showDate, today } from "@/lib/gst";
import type { Invoice } from "@/lib/invoice";
import { formatRupees, fromPaise } from "@/lib/money";
import { useConfirm } from "./useConfirm";
import { useUnsavedWarning } from "./useUnsavedWarning";

type Props = { invoice: Invoice; lines: CreditLine[] };

// Next.js keeps a page's state after leaving it; come back to a fresh form.
export default function CreditForm({ invoice, lines }: Props) {
  const [round, setRound] = useState(0);
  useEffect(() => () => setRound((n) => n + 1), []);
  return <Form key={`${round}-${invoice.credited}`} invoice={invoice} lines={lines} />;
}

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

function Form({ invoice, lines }: Props) {
  const uid = useId();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const key = useRef(""); // the same for every try of this form, so it is saved only once
  const [input, setInput] = useState<CreditInput>({ kind: "return", credit_date: today(), reason: "", lines: {} });
  const [errors, setErrors] = useState<CreditErrors>({});
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, startTransition] = useTransition();
  const { note, confirm, dialog } = useConfirm();
  useUnsavedWarning(dirty);

  const { totals, errors: now } = checkCredit(input, invoice, lines);
  const gst = invoice.tax_type !== "none";
  const change = (next: Partial<CreditInput>, ...clear: string[]) => {
    setDirty(true);
    setMessage("");
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !clear.includes(k))));
    setInput((i) => ({ ...i, ...next }));
  };
  // A quantity makes no sense as an amount, so changing the type empties the lines.
  const setKind = (kind: string) => change({ kind, lines: {} }, "kind", "lines", ...lines.map((l) => l.key));
  const fillAll = () => change(
    { lines: Object.fromEntries(lines.map((l) => [l.key, l.taxable > 0 ? fromPaise(byQuantity(l, input.kind) ? l.quantity : l.taxable).replace(/\.?0+$/, "") : ""])) },
    "lines", ...lines.map((l) => l.key),
  );

  const show = (found: CreditErrors) => {
    setErrors(found);
    const boxes = [...(form.current?.elements ?? [])] as HTMLInputElement[];
    boxes.find((b) => found[b.name])?.focus();
  };
  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    show(now);
    if (Object.keys(now).length) return setMessage(now.lines ?? "Please check the marked fields.");
    confirm({
      title: "Make this credit note?",
      text: `${formatRupees(totals.total)} is taken off invoice ${invoice.number}. A credit note is locked: it cannot be edited, deleted or cancelled later.`,
      button: "Make credit note",
      run: async () => {
        key.current ||= newKey();
        const result: CreditResult = await saveCreditNote(invoice.id, key.current, invoice.credited, input)
          .catch(() => ({ ok: false, message: "No answer from the server. Try again: it is never saved twice." }));
        if (result.ok) setDirty(false);
        else if (result.errors) show(result.errors);
        if (result.ok) startTransition(() => router.replace(`/admin/credit-notes/${result.id}?saved=1`));
        return result;
      },
    });
  }

  const describe = (name: string, hint?: string) => ({
    id: uid + name, name, "aria-invalid": errors[name] ? (true as const) : undefined, "aria-describedby": errors[name] || hint ? `${uid + name}-note` : undefined,
  });
  const below = (name: string, hint?: string) =>
    (errors[name] || hint) && <p id={`${uid + name}-note`} className={errors[name] ? "adm-field-err" : "adm-field-hint"}>{errors[name] || hint}</p>;
  const status = message || (note.ok ? "" : note.text);

  return (
    <>
      <form ref={form} onSubmit={onSubmit} noValidate className="q-form r-form adm-touch">
        <section className="adm-card adm-form"><div className="adm-form-body">
          <h3>For invoice {invoice.number}</h3>
          <p className="adm-form-hint">{invoice.customer_name} · {showDate(invoice.invoice_date)} · {rupees(invoice.grand_total)}{invoice.credited > 0 && ` · Already credited ${rupees(invoice.credited)}`}</p>
          <div className="adm-fields">
            <div className="field">
              <label htmlFor={`${uid}kind`}>Type</label>
              <select {...describe("kind")} value={input.kind} onChange={(e) => setKind(e.target.value)}>
                {CREDIT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
              {below("kind", input.kind === "return" ? "Enter how many came back." : "Enter how much to take off each price.")}
            </div>
            <div className="field">
              <label htmlFor={`${uid}credit_date`}>Date</label>
              <input type="date" {...describe("credit_date")} min={invoice.invoice_date} max={today()} value={input.credit_date} onChange={(e) => change({ credit_date: e.target.value }, "credit_date")} />
              {below("credit_date")}
            </div>
            <div className="field wide">
              <label htmlFor={`${uid}reason`}>Reason</label>
              <input type="text" {...describe("reason")} maxLength={300} autoComplete="off" value={input.reason} onChange={(e) => change({ reason: e.target.value }, "reason")} />
              {below("reason", "The customer sees this on the credit note.")}
            </div>
          </div>
        </div></section>
        <section className="adm-card adm-form"><div className="adm-form-body">
          <div className="cn-head"><h3>What to credit</h3><button type="button" className="q-textbtn" onClick={fillAll}>Fill in all that is left</button></div>
          {errors.lines && <p className="adm-field-err" role="alert">{errors.lines}</p>}
          <ul className="cn-lines">
            {lines.map((l) => {
              const counted = byQuantity(l, input.kind);
              const none = l.taxable <= 0 || (counted && l.quantity <= 0);
              return (
                <li key={l.key}>
                  <div>
                    <strong>{l.name}</strong>
                    <p>{l.sold !== null && `${plain(l.sold / 100)} ${l.unit} sold · `}{formatRupees(l.allTaxable)}{gst && ` + ${plain(l.gst ?? 0)}% GST`}</p>
                  </div>
                  <div className="field">
                    <label htmlFor={uid + l.key}>{counted ? `Quantity returned (${l.unit})` : `Amount to credit${gst ? " before GST" : ""} (₹)`}</label>
                    <input
                      type="text" inputMode="decimal" autoComplete="off" maxLength={14} disabled={none} {...describe(l.key, "left")}
                      value={input.lines[l.key] ?? ""} onChange={(e) => change({ lines: { ...input.lines, [l.key]: e.target.value } }, l.key, "lines")}
                    />
                    {below(l.key, none ? "Already fully credited." : `At most ${counted ? `${plain(l.quantity / 100)} ${l.unit}` : formatRupees(l.taxable)}`)}
                  </div>
                </li>
              );
            })}
          </ul>
          <dl className="q-sums">
            <div><dt>{gst ? "Amount before GST" : "Amount"}</dt><dd>{formatRupees(totals.taxable)}</dd></div>
            {gst && <div><dt>GST</dt><dd>{formatRupees(totals.tax)}</dd></div>}
            {totals.roundOff !== 0 && <div><dt>Round off</dt><dd>{totals.roundOff < 0 && "- "}{formatRupees(Math.abs(totals.roundOff))}</dd></div>}
            <div><dt><strong>Total credit</strong></dt><dd><strong>{formatRupees(totals.total)}</strong></dd></div>
          </dl>
          <p className="adm-field-hint">The rates, discount and GST are the same as on the invoice.</p>
        </div></section>
        <div className="q-bar">
          <p role="status">{status}</p>
          <Link href={`/admin/invoices/${invoice.id}`} className="btn btn-plain">Back</Link>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Opening…" : "Make credit note"}</button>
        </div>
      </form>
      {dialog}
    </>
  );
}
