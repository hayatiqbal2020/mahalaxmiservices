"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveQuotationSettings, type Picture } from "@/app/admin/quotation-actions";
import { checkSettings, MAX_IMAGE_BYTES, SETTINGS_FIELDS, SETTINGS_LIMITS, STATES, type QuotationErrors, type SettingsField, type SettingsInput } from "@/lib/quotation";
import { useUnsavedWarning } from "./useUnsavedWarning";

type Props = { start: SettingsInput; logo: string; signature: string };

// Phone photos are large, so the picture is made smaller before uploading.
async function shrink(file: File) {
  const image = await createImageBitmap(file);
  for (const [size, type] of [[900, file.type], [700, "image/jpeg"], [450, "image/jpeg"]] as const) {
    const scale = Math.min(1, size / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const draw = canvas.getContext("2d")!;
    if (type === "image/jpeg") { // JPG has no transparency
      draw.fillStyle = "#fff";
      draw.fillRect(0, 0, canvas.width, canvas.height);
    }
    draw.drawImage(image, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL(type, 0.88);
    if (url.length * 0.75 <= MAX_IMAGE_BYTES) return url;
  }
  throw new Error("too large");
}

// Next.js keeps a page's state after leaving it; come back to a fresh form.
export default function QuotationSettingsForm(props: Props) {
  const [round, setRound] = useState(0);
  useEffect(() => () => setRound((n) => n + 1), []);
  return <Form key={round} {...props} />;
}

function Form({ start, logo, signature }: Props) {
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const [errors, setErrors] = useState<QuotationErrors>({});
  const [message, setMessage] = useState({ ok: false, text: "" });
  const [dirty, setDirty] = useState(false);
  const [pictures, setPictures] = useState<{ logo?: string | null; signature?: string | null }>({}); // changed ones only
  const [pending, startTransition] = useTransition();
  useUnsavedWarning(dirty);

  async function onPicture(which: "logo" | "signature", file: File | undefined) {
    if (!file) return;
    setErrors((e) => ({ ...e, [which]: "" }));
    try {
      if (!["image/png", "image/jpeg"].includes(file.type)) throw new Error("type");
      const url = await shrink(file);
      setPictures((p) => ({ ...p, [which]: url }));
      setDirty(true);
    } catch {
      setErrors((e) => ({ ...e, [which]: "This file cannot be used. Choose a PNG or JPG picture." }));
    }
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current) return;
    const data = new FormData(e.currentTarget);
    const input = Object.fromEntries(SETTINGS_FIELDS.map((f) => [f, String(data.get(f) ?? "")])) as SettingsInput;
    const show = (found: QuotationErrors) => {
      setErrors(found);
      const boxes = [...(form.current?.elements ?? [])] as HTMLInputElement[];
      boxes.find((b) => found[b.name])?.focus();
    };
    const found = checkSettings(input).errors as QuotationErrors;
    show(found);
    if (Object.keys(found).length) return setMessage({ ok: false, text: "Please check the marked fields." });
    setMessage({ ok: false, text: "" });
    const upload = (v: string | null | undefined): Picture => (v ? v.split(",")[1] : v);
    saving.current = true;
    startTransition(async () => {
      const result = await saveQuotationSettings(input, upload(pictures.logo), upload(pictures.signature))
        .catch(() => ({ ok: false, message: "Something went wrong. Please try again.", errors: undefined }));
      saving.current = false;
      setMessage({ ok: result.ok, text: result.message });
      if (result.ok) {
        setDirty(false);
        setPictures({});
      } else show(result.errors ?? {});
    });
  }

  const note = (name: string, hint?: string) =>
    (errors[name] || hint) && <p id={`${uid + name}-note`} className={errors[name] ? "adm-field-err" : "adm-field-hint"}>{errors[name] || hint}</p>;
  const props = (name: SettingsField, hint?: string) => ({
    id: uid + name, name, defaultValue: start[name], maxLength: SETTINGS_LIMITS[name] + 5,
    "aria-invalid": errors[name] ? (true as const) : undefined, "aria-describedby": errors[name] || hint ? `${uid + name}-note` : undefined,
  });
  const field = (name: SettingsField, label: string, attrs: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <div className="field"><label htmlFor={uid + name}>{label}</label><input type="text" autoComplete="off" {...attrs} {...props(name, hint)} />{note(name, hint)}</div>
  );
  const picture = (which: "logo" | "signature", label: string, saved: string, empty: string) => {
    const shown = pictures[which] === undefined ? saved : pictures[which];
    return (
      <div className="field">
        <label htmlFor={uid + which}>{label}</label>
        <div className="q-picture">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture chosen just now or from the database */}
          {shown ? <img src={shown} alt={label} /> : <span>{empty}</span>}
        </div>
        <input id={uid + which} type="file" accept="image/png,image/jpeg" onChange={(e) => { onPicture(which, e.target.files?.[0]); e.target.value = ""; }} />
        {shown && <button type="button" className="q-textbtn" onClick={() => { setPictures((p) => ({ ...p, [which]: null })); setDirty(true); }}>Remove</button>}
        {note(which, "PNG or JPG.")}
      </div>
    );
  };

  return (
    <form ref={form} onSubmit={onSubmit} onInput={() => setDirty(true)} noValidate className="q-form adm-touch">
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>Business details</h3>
        <p className="adm-form-hint">Printed at the top of every quotation. Quotations you already sent keep the details they had.</p>
        <div className="adm-fields">
          {field("name", "Business name")}
          {field("gstin", "GSTIN", { autoCapitalize: "characters" }, "Leave empty only if you are not registered: quotations then have no GST.")}
          <div className="field wide"><label htmlFor={`${uid}address`}>Address</label><textarea rows={3} {...props("address")}></textarea>{note("address")}</div>
          <div className="field">
            <label htmlFor={`${uid}state`}>State</label>
            <select id={`${uid}state`} name="state" defaultValue={start.state} aria-invalid={errors.state ? true : undefined}>
              <option value="">Select</option>
              {STATES.map((s) => <option key={s}>{s}</option>)}
            </select>
            {note("state")}
          </div>
          {field("phone", "Phone", { type: "tel", inputMode: "tel" })}
          {field("email", "Email", { type: "email", inputMode: "email" })}
          <div></div>
          {picture("logo", "Logo", logo, "Your website logo is used.")}
          {picture("signature", "Signature", signature, "None. A blank space is left to sign.")}
        </div>
      </div></section>
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>Bank and UPI</h3>
        <p className="adm-form-hint">Shown to customers on the quotation. Leave empty what you do not want to show.</p>
        <div className="adm-fields">
          {field("account_name", "Account name")}
          {field("bank_name", "Bank and branch")}
          {field("account_number", "Account number", { inputMode: "numeric" })}
          {field("ifsc", "IFSC", { autoCapitalize: "characters" })}
          {field("upi_id", "UPI ID")}
        </div>
      </div></section>
      <section className="adm-card adm-form"><div className="adm-form-body">
        <h3>New quotations</h3>
        <p className="adm-form-hint">Filled in for you each time. You can still change them on a quotation.</p>
        <div className="adm-fields">
          {field("validity_days", "Valid for (days)", { inputMode: "numeric" })}
          {field("number_prefix", "Number prefix", { autoCapitalize: "characters" }, `For example ${start.number_prefix}-${new Date().getFullYear()}-001`)}
          <div className="field wide"><label htmlFor={`${uid}terms`}>Terms and conditions</label><textarea rows={6} {...props("terms")}></textarea>{note("terms")}</div>
        </div>
      </div></section>
      <div className="q-bar">
        <p role="status" className={message.ok ? "ok" : undefined}>{message.text}</p>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
      </div>
    </form>
  );
}
