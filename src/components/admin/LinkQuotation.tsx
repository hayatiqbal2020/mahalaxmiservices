"use client";

import { useRef, useState, useTransition } from "react";
import { customerFromQuotation, linkQuotation, type CustomerResult } from "@/app/admin/customer-actions";
import type { CustomerMatch } from "@/lib/customer";

function useLink() {
  const busy = useRef(false); // blocks a second tap before the buttons switch off
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  function run(work: () => Promise<CustomerResult>) {
    if (busy.current) return;
    busy.current = true;
    setMessage("");
    startTransition(async () => {
      const result = await work().catch(() => ({ ok: false, message: "Something went wrong. Please try again." }));
      busy.current = false;
      if (!result.ok) setMessage(result.message);
    });
  }
  return { message, pending, run };
}

// The choices for one quotation on the review page.
export default function LinkQuotation({ id, label, matches }: { id: number; label: string; matches: CustomerMatch[] }) {
  const { message, pending, run } = useLink();
  return (
    <div className="c-suggest" role="group" aria-label={`Customer for ${label}`}>
      {matches.map((c) => (
        <button key={c.id} type="button" disabled={pending} onClick={() => run(() => linkQuotation(id, c.id))}>
          <span>Link to <strong>{c.name}</strong>{c.company && ` · ${c.company}`}<small>{[c.phone, c.state].filter(Boolean).join(" · ")}</small></span>
          <b>{c.reason}</b>
        </button>
      ))}
      <button type="button" disabled={pending} onClick={() => run(() => customerFromQuotation(id))}>
        <span>{matches.length ? "None of these: add as a new customer" : "Add as a new customer"}</span>
      </button>
      {message && <p className="adm-field-err" role="alert">{message}</p>}
    </div>
  );
}

export function UnlinkQuotation({ id, label }: { id: number; label: string }) {
  const { message, pending, run } = useLink();
  return (
    <>
      <button type="button" className="q-textbtn" disabled={pending} aria-label={`Remove ${label} from this customer`} onClick={() => run(() => linkQuotation(id, null))}>
        {pending ? "Removing…" : "Not this customer"}
      </button>
      {message && <p className="adm-field-err" role="alert">{message}</p>}
    </>
  );
}
