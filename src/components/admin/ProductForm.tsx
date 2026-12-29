"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveProduct } from "@/app/admin/product-actions";
import {
  checkProduct,
  PRODUCT_CATEGORIES,
  PRODUCT_FIELDS,
  PRODUCT_TYPES,
  PRODUCT_UNITS,
  type ProductErrors,
  type ProductField,
  type ProductInput,
} from "@/lib/product";
import { useUnsavedWarning } from "./useUnsavedWarning";

const GENERAL = "Something went wrong. Please try again.";

// One form for adding (no id) and editing an item. `start` fills the boxes.
// Inside another screen, `onSaved` and `onCancel` replace moving to other pages.
export default function ProductForm({
  id = null,
  start,
  onSaved,
  onCancel,
}: {
  id?: number | null;
  start: Partial<ProductInput>;
  onSaved?: (id: number, input: ProductInput) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  // Saving refreshes the page data; the form keeps the values it opened with.
  const [first] = useState(start);
  const [round, setRound] = useState({ n: 0, start }); // a new round is a fresh form
  const [errors, setErrors] = useState<ProductErrors>({});
  const [message, setMessage] = useState({ ok: false, text: "" });
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  const saving = useRef(false); // blocks a second tap before the buttons switch off
  useUnsavedWarning(dirty);

  function fresh(values: Partial<ProductInput>) {
    setRound((r) => ({ n: r.n + 1, start: values }));
    setErrors({});
    setDirty(false);
  }

  // Next.js keeps a page's state after leaving it; come back to a clean form.
  useEffect(
    () => () => {
      setRound((r) => ({ n: r.n + 1, start: first }));
      setErrors({});
      setMessage({ ok: false, text: "" });
      setDirty(false);
    },
    [first],
  );

  function showErrors(found: ProductErrors) {
    setErrors(found);
    const boxes = [...(form.current?.elements ?? [])] as HTMLInputElement[]; // top to bottom
    boxes.find((box) => found[box.name as ProductField])?.focus();
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current) return;
    const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const another = button?.value === "another";
    const data = new FormData(e.currentTarget);
    const input = Object.fromEntries(PRODUCT_FIELDS.map((f) => [f, String(data.get(f) ?? "")])) as ProductInput;
    setMessage({ ok: false, text: "" });
    const found = checkProduct(input).errors;
    showErrors(found);
    if (Object.keys(found).length) return;

    saving.current = true;
    startTransition(async () => {
      const result = await saveProduct(id, input).catch(() => ({ ok: false, message: GENERAL, errors: undefined, id: undefined }));
      saving.current = false;
      if (!result.ok) {
        showErrors(result.errors ?? {});
        return setMessage({ ok: false, text: result.message });
      }
      setDirty(false);
      if (onSaved && result.id) return onSaved(result.id, input);
      if (!another) return router.push(`/admin/products/${result.id}`);
      // The next item is often the same kind of thing.
      fresh({ type: input.type, category: input.category, unit: input.unit });
      setMessage({ ok: true, text: `${[input.name.trim(), input.size.trim()].filter(Boolean).join(" ")} was saved. Add the next one.` });
    });
  }

  // Label, box and error message for one field.
  const field = (name: ProductField, label: string, wide: boolean, box: (props: object) => React.ReactNode, hint?: string) => (
    <div className={`field${wide ? " wide" : ""}`}>
      <label htmlFor={uid + name}>{label}</label>
      {box({
        id: uid + name,
        name,
        defaultValue: round.start[name] ?? "",
        "aria-invalid": errors[name] ? true : undefined,
        "aria-describedby": errors[name] || hint ? `${uid + name}-note` : undefined,
      })}
      {(errors[name] || hint) && (
        <p id={`${uid + name}-note`} className={errors[name] ? "adm-field-err" : "adm-field-hint"}>{errors[name] ?? hint}</p>
      )}
    </div>
  );

  return (
    <>
      {message.ok && <p className="note adm-toast ok" role="status">{message.text}</p>}
      <div className={onSaved ? "adm-touch" : "adm-record adm-touch"}>
        <section className="adm-card adm-form">
          <form key={round.n} ref={form} onSubmit={onSubmit} onInput={() => setDirty(true)} noValidate>
            <div className="adm-form-body">
              <h3>Item details</h3>
              <p className="adm-form-hint">Add each size as its own item, so every size can have its own rate.</p>
              <div className="adm-fields">
                {field("name", "Name", true, (p) => <input {...p} type="text" maxLength={160} placeholder="e.g. ABC Fire Extinguisher" autoFocus={!id} />)}
                {field("type", "Type", false, (p) => (
                  <select {...p}>
                    <option value="">Select</option>
                    {PRODUCT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                ))}
                {field("category", "Category", false, (p) => (
                  <select {...p}>
                    <option value="">Select</option>
                    {PRODUCT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                ))}
                {field("size", "Size (optional)", false, (p) => <input {...p} type="text" maxLength={40} placeholder="e.g. 6 kg" />)}
                {field("unit", "Unit", false, (p) => (
                  <select {...p}>
                    <option value="">Select</option>
                    {PRODUCT_UNITS.map((u) => <option key={u}>{u}</option>)}
                  </select>
                ))}
              </div>
              <hr />
              <h3>Price and tax</h3>
              <p className="adm-form-hint">These fill in automatically on a quotation, where you can still change them. The wholesale price is for you only and does not go on quotations.</p>
              <div className="adm-fields">
                {field("default_rate", "Rate before GST (₹)", false, (p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" />)}
                {field("wholesale_price", "Wholesale price before GST (₹, optional)", false, (p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" />)}
                {field("gst_percent", "GST % (optional)", false, (p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" />)}
                {field("hsn_sac", "HSN/SAC code (optional)", false, (p) => <input {...p} type="text" inputMode="numeric" autoComplete="off" maxLength={12} />)}
                {field("description", "Description (optional)", true, (p) => <textarea {...p} rows={3} maxLength={1000}></textarea>, "Shown to the customer on quotations.")}
              </div>
            </div>
            <div className="adm-form-foot">
              <p role="alert" className="err">{message.ok ? "" : message.text}</p>
              <div className="adm-actions">
                {onCancel ? (
                  <button type="button" className="btn btn-plain" onClick={onCancel}>Cancel</button>
                ) : (
                  <Link href={id ? `/admin/products/${id}` : "/admin/products"} className="btn btn-plain">Cancel</Link>
                )}
                {!id && !onSaved && <button type="submit" name="then" value="another" className="btn btn-plain" disabled={pending}>Save and add another</button>}
                <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
              </div>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
