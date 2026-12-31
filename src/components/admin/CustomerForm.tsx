"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveCustomer } from "@/app/admin/customer-actions";
import { checkCustomer, CUSTOMER_LIMITS, type CustomerErrors, type CustomerInput, type CustomerKey, type CustomerMatch } from "@/lib/customer";
import { stateOfGstin, STATES } from "@/lib/gst";
import { useUnsavedWarning } from "./useUnsavedWarning";

type Props = { id?: number | null; start: CustomerInput };

// Next.js keeps a page's state after leaving it; come back to a fresh form.
export default function CustomerForm(props: Props) {
  const [round, setRound] = useState(0);
  useEffect(() => () => setRound((n) => n + 1), []);
  return <Form key={round} {...props} />;
}

function Form({ id = null, start }: Props) {
  const router = useRouter();
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const [fields, setFields] = useState(start);
  const [errors, setErrors] = useState<CustomerErrors>({});
  const [message, setMessage] = useState("");
  const [matches, setMatches] = useState<CustomerMatch[]>([]);
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  useUnsavedWarning(dirty);

  function set(name: CustomerKey, value: string) {
    setDirty(true);
    setMatches([]);
    setMessage("");
    setFields((f) => ({
      ...f, [name]: value,
      // A full GSTIN tells the state.
      ...(name === "gstin" && value.trim().length === 15 && { state: stateOfGstin(value) ?? f.state }),
    }));
  }
  function show(found: CustomerErrors) {
    setErrors(found);
    const boxes = [...(form.current?.elements ?? [])] as HTMLInputElement[]; // top to bottom
    boxes.find((b) => found[b.name as CustomerKey])?.focus();
  }
  function save(anyway: boolean) {
    if (saving.current) return;
    const found = checkCustomer(fields).errors;
    show(found);
    if (Object.keys(found).length) return setMessage("Please check the marked fields.");
    setMessage("");
    saving.current = true;
    startTransition(async () => {
      const result = await saveCustomer(id, fields, anyway)
        .catch(() => ({ ok: false, message: "Something went wrong. Please try again.", id: undefined, errors: undefined, matches: undefined }));
      saving.current = false;
      if (!result.ok) {
        show(result.errors ?? {});
        setMatches(result.matches ?? []);
        return setMessage(result.message);
      }
      setDirty(false);
      router.push(`/admin/customers/${result.id}`);
    });
  }

  const field = (name: CustomerKey, label: string, attrs: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const props = {
      id: uid + name, name, value: fields[name],
      "aria-invalid": errors[name] ? (true as const) : undefined, "aria-describedby": errors[name] ? `${uid + name}-note` : undefined,
    };
    const wide = name.endsWith("_address");
    return (
      <div className={`field${wide ? " wide" : ""}`}>
        <label htmlFor={props.id}>{label}</label>
        {wide ? (
          <textarea rows={3} maxLength={CUSTOMER_LIMITS[name]} {...props} onChange={(e) => set(name, e.target.value)}></textarea>
        ) : name === "state" ? (
          <select {...props} onChange={(e) => set(name, e.target.value)}>
            <option value="">Select</option>
            {STATES.map((s) => <option key={s}>{s}</option>)}
          </select>
        ) : (
          <input type="text" autoComplete="off" maxLength={CUSTOMER_LIMITS[name] + 5} {...attrs} {...props} onChange={(e) => set(name, e.target.value)} />
        )}
        {errors[name] && <p id={`${props.id}-note`} className="adm-field-err">{errors[name]}</p>}
      </div>
    );
  };

  return (
    <div className="adm-touch"><section className="adm-card adm-form"><form ref={form} noValidate onSubmit={(e) => { e.preventDefault(); save(false); }}>
      <div className="adm-form-body">
        <h3>Customer details</h3>
        <p className="adm-form-hint">Filled in for you on new quotations. Documents you already made keep the details they had.</p>
        <div className="adm-fields">
          {field("name", "Name")}
          {field("phone", "Phone (optional)", { type: "tel", inputMode: "tel" })}
          {field("company", "Company (optional)")}
          {field("email", "Email (optional)", { type: "email", inputMode: "email" })}
          {field("billing_address", "Billing address (optional)")}
          {field("site_address", "Site address, if different (optional)")}
          {field("gstin", "GSTIN (optional)", { autoCapitalize: "characters" })}
          {field("state", "State")}
        </div>
        {matches.length > 0 && (
          <div className="c-suggest" role="group" aria-label="Customers you already have">
            <p>You already have {matches.length === 1 ? "this customer" : "these customers"} with the same phone or GSTIN:</p>
            {matches.map((c) => (
              <Link key={c.id} href={`/admin/customers/${c.id}`}>
                <span><strong>{c.name}</strong>{c.company && ` · ${c.company}`}<small>{[c.phone, c.state].filter(Boolean).join(" · ")}</small></span>
                <b>Open</b>
              </Link>
            ))}
            <button type="button" disabled={pending} onClick={() => save(true)}><span>This is someone else: add a new customer</span></button>
          </div>
        )}
      </div>
      <div className="adm-form-foot">
        <p className="err" role="alert">{message}</p>
        <div className="adm-actions">
          <Link href={id ? `/admin/customers/${id}` : "/admin/customers"} className="btn btn-plain">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save customer"}</button>
        </div>
      </div>
    </form></section></div>
  );
}
