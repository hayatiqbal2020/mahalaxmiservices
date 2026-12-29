"use client";

import { useState, useTransition } from "react";
import { setProductActive } from "@/app/admin/product-actions";

// Activate / Deactivate button, used in the list and on the item's page.
export default function ProductToggle({ id, title, active }: { id: number; title: string; active: boolean }) {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function onClick() {
    setError("");
    startTransition(async () => {
      const result = await setProductActive(id, !active).catch(() => ({ ok: false, message: "Something went wrong. Please try again." }));
      if (!result.ok) setError(result.message);
    });
  }

  const label = active ? "Deactivate" : "Activate";
  return (
    <span className="adm-toggle">
      <button type="button" className="btn btn-plain" aria-label={`${label} ${title}`} disabled={pending} onClick={onClick}>
        {pending ? "Saving…" : label}
      </button>
      {error && <small role="alert">{error}</small>}
    </span>
  );
}
