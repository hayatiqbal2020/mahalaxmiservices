"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { updateEnquiry, type FormState } from "@/app/admin/actions";
import { sourceLabel, statusInfo } from "@/lib/enquiry-status";
import ActionBar from "./ActionBar";
import DeleteEnquiry from "./DeleteEnquiry";
import EnquiryFields from "./EnquiryFields";
import PageHead from "./PageHead";
import StatusPath from "./StatusPath";

type EnquiryRecord = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  service: string | null;
  message: string | null;
  source: string;
  status: string;
  notes: string;
  received: string;
  updated: string;
};

const FIELDS = ["name", "phone", "email", "service", "message", "source", "status", "notes"] as const;
const blank: FormState = { ok: false, message: "" };
const tidy = (v: unknown) => String(v ?? "").replace(/\r\n/g, "\n").trim();

function Detail({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={wide ? "wide" : undefined}><dt>{label}</dt><dd>{children}</dd></div>;
}

// One enquiry: plain text to read, or a form after pressing Edit.
export default function EnquiryView({ record, side }: { record: EnquiryRecord; side: React.ReactNode }) {
  const [result, setResult] = useState(blank);
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const deleteBox = useRef<HTMLDialogElement>(null);
  // A pressed step shows straight away; the old one comes back if saving failed.
  const [shownStatus, showStatus] = useOptimistic(record.status);
  const status = statusInfo(shownStatus);

  // Next.js keeps a page's state after leaving it; come back to a clean view.
  useEffect(
    () => () => {
      setEditing(false);
      setResult(blank);
    },
    [],
  );

  function edit(on: boolean) {
    setResult(blank);
    setEditing(on);
  }

  function onSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = new FormData(e.currentTarget);
    const changed = FIELDS.filter((f) => tidy(typed.get(f)) !== tidy(record[f]));
    if (!changed.length) return edit(false);
    const form = new FormData(); // only what changed is sent
    form.set("id", String(record.id));
    changed.forEach((f) => form.set(f, tidy(typed.get(f))));
    save(form);
  }

  function onStatus(value: string) {
    const form = new FormData();
    form.set("id", String(record.id));
    form.set("status", value);
    return save(form, value);
  }

  // Resolves to true once the change is really saved.
  function save(form: FormData, newStatus?: string) {
    return new Promise<boolean>((resolve) => {
      startTransition(async () => {
        if (newStatus) showStatus(newStatus);
        const saved = await updateEnquiry(blank, form).catch(() => ({
          ok: false,
          message: "Something went wrong. Please try again.",
        }));
        setResult(
          saved.ok
            ? { ok: true, message: newStatus ? `Status changed to ${statusInfo(newStatus).label}.` : "Changes saved." }
            : saved,
        );
        if (saved.ok) setEditing(false);
        resolve(saved.ok);
      });
    });
  }

  const head = (
    <div className="adm-form-head">
      <div>
        <h2>#{record.id}</h2>
        <p>Received {record.received}</p>
      </div>
      <span className={`pill ${status.tone}`}><i></i>{status.label}</span>
    </div>
  );

  return (
    <>
      <PageHead
        title="Enquiry"
        actions={!editing && <Link href="/admin/enquiries" className="btn btn-plain">Back to enquiries</Link>}
      />
      {!editing && result.message && (
        <p className={`note adm-toast ${result.ok ? "ok" : "err"}`} role="status">{result.message}</p>
      )}
      {!editing && (
        <section className="adm-card q-actions adm-touch" aria-label="Actions">
          <ActionBar
            actions={[
              { label: "Create quotation", icon: "quote", tone: "primary", href: `/admin/quotations/new?enquiry=${record.id}` },
              { label: "Edit", icon: "edit", onClick: () => edit(true) },
              { label: "Delete", icon: "trash", tone: "danger", onClick: () => deleteBox.current?.showModal() },
            ]}
          />
          <DeleteEnquiry id={record.id} name={record.name} dialog={deleteBox} />
        </section>
      )}
      {!editing && <StatusPath status={shownStatus} pending={pending} error={result.ok ? "" : result.message} onChange={onStatus} />}
      <div className="adm-record">
        <section className="adm-card adm-form">
          {editing ? (
            <form onSubmit={onSave}>
              <div className="adm-form-body">
                {head}
                <h3>Customer information</h3>
                <p className="adm-form-hint">Correct the details the customer sent.</p>
                <EnquiryFields record={record} />
              </div>
              <div className="adm-form-foot">
                <p role="alert" className="err">{result.message}</p>
                <div className="adm-actions">
                  <button type="button" className="btn btn-plain" disabled={pending} onClick={() => edit(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
                </div>
              </div>
            </form>
          ) : (
            <div className="adm-form-body">
              {head}
              <h3>Customer information</h3>
              <p className="adm-form-hint">Contact details and what they asked for.</p>
              <dl className="adm-details">
                <Detail label="Customer name">{record.name}</Detail>
                <Detail label="Service">{record.service || "—"}</Detail>
                <Detail label="Phone"><a href={`tel:${record.phone}`}>{record.phone}</a></Detail>
                <Detail label="Email">{record.email ? <a href={`mailto:${record.email}`}>{record.email}</a> : "—"}</Detail>
                <Detail label="Enquiry source">{sourceLabel(record.source)}</Detail>
                <Detail label="Message" wide>{record.message || "—"}</Detail>
              </dl>
              <hr />
              <h3>Follow-up</h3>
              <p className="adm-form-hint">Your own progress and notes. The customer does not see these.</p>
              <dl className="adm-details">
                <Detail label="Status">{status.label}</Detail>
                <Detail label="Last updated">{record.updated || "Not updated yet"}</Detail>
                <Detail label="Notes" wide>{record.notes || "No notes yet"}</Detail>
              </dl>
            </div>
          )}
        </section>
        {side}
      </div>
    </>
  );
}
