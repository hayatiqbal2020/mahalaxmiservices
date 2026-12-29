"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createEnquiry } from "@/app/admin/actions";
import EnquiryFields from "./EnquiryFields";

// Adds an enquiry that came by phone or email. Once saved, the server action
// opens the new record.
export default function NewEnquiryForm() {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);

  // Next.js keeps a page's state after leaving it; come back to an empty form.
  useEffect(() => {
    const el = form.current;
    return () => {
      el?.reset();
      setError("");
    };
  }, []);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = new FormData(e.currentTarget);
    setError("");
    startTransition(async () => {
      const result = await createEnquiry(typed).catch((err) => {
        unstable_rethrow(err); // the redirect to the new record
        return { ok: false, message: "Something went wrong. Please try again." };
      });
      setError(result?.message ?? "");
    });
  }

  return (
    <form ref={form} onSubmit={onSubmit}>
      <div className="adm-form-body">
        <h3>Customer information</h3>
        <p className="adm-form-hint">Contact details and what they asked for.</p>
        <EnquiryFields />
      </div>
      <div className="adm-form-foot">
        <p role="alert" className="err">{error}</p>
        <div className="adm-actions">
          <Link href="/admin/enquiries" className="btn btn-plain">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </form>
  );
}
