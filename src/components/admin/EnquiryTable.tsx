"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { updateEnquiry, type FormState } from "@/app/admin/actions";
import {
  ENQUIRY_STATUSES,
  statusInfo,
  type EnquiryStatus,
} from "@/lib/enquiry-status";
import { useAdminSearch } from "./AdminShell";

type Row = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  service: string | null;
  message: string | null;
  status: string;
  notes: string;
  received: string;
};

type Filter = "all" | EnquiryStatus;
const blank: FormState = { ok: false, message: "" };

export default function EnquiryTable({
  rows: initial,
  error,
}: {
  rows: Row[];
  error: string;
}) {
  const search = useAdminSearch();
  const params = useSearchParams();
  const fromUrl = params.get("status");
  const deleted = params.get("deleted") ?? ""; // set after deleting a record
  const [filter, setFilter] = useState<Filter>(
    ENQUIRY_STATUSES.some((s) => s.value === fromUrl) ? (fromUrl as EnquiryStatus) : "all",
  );
  // A new status shows straight away, then the saved copy takes over
  // (or the old status comes back if saving failed).
  const [rows, showStatus] = useOptimistic(
    initial,
    (all, change: { id: number; status: string }) =>
      all.map((r) => (r.id === change.id ? { ...r, status: change.status } : r)),
  );
  const [toast, setToast] = useState(blank);
  const [pending, startTransition] = useTransition();

  const matching = search
    ? rows.filter((e) =>
        [`#${e.id}`, e.name, e.phone, e.email, e.service, e.message, e.notes, e.received, statusInfo(e.status).label]
          .join(" ")
          .toLowerCase()
          .includes(search),
      )
    : rows;
  const counts = Object.fromEntries(
    ENQUIRY_STATUSES.map((s) => [s.value, matching.filter((e) => e.status === s.value).length]),
  );
  const shown = filter === "all" ? matching : matching.filter((e) => e.status === filter);

  function saveStatus(id: number, status: string) {
    const form = new FormData();
    form.set("id", String(id));
    form.set("status", status);
    startTransition(async () => {
      showStatus({ id, status });
      const result = await updateEnquiry(blank, form).catch(() => ({
        ok: false,
        message: "Something went wrong. Please try again.",
      }));
      setToast(result.ok ? blank : result);
    });
  }

  return (
    <>
      {/^\d+$/.test(deleted) && !toast.message && (
        <p className="note adm-toast ok" role="status">Enquiry #{deleted} was deleted.</p>
      )}
      {toast.message && (
        <p className={`note adm-toast ${toast.ok ? "ok" : "err"}`} role="status">{toast.message}</p>
      )}
      <section className="adm-card">
        <div className="adm-card-head">
          <div>
            <h2>Customer enquiries <span className="adm-count">{shown.length}</span></h2>
            <p>{search ? `Matching “${search}”` : "From the website form, newest first"}</p>
          </div>
        </div>
        <div className="adm-tabs" role="tablist" aria-label="Filter by status">
          <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
            All <span>{matching.length}</span>
          </button>
          {ENQUIRY_STATUSES.map((s) => (
            <button type="button" role="tab" key={s.value} aria-selected={filter === s.value} className={filter === s.value ? "on" : ""} onClick={() => setFilter(s.value)}>
              {s.label} <span>{counts[s.value]}</span>
            </button>
          ))}
        </div>
        {error ? (
          <p className="adm-empty">{error}</p>
        ) : shown.length ? (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead><tr><th>#</th><th>Customer</th><th>Service</th><th>Created on</th><th>Follow up</th></tr></thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} className={e.status === "new" ? "is-new" : undefined}>
                    <td data-label="#" className="nowrap">
                      <Link href={`/admin/enquiries/${e.id}`} className="adm-num" aria-label={`Open enquiry ${e.id} from ${e.name}`}>#{e.id}</Link>
                    </td>
                    <td data-label="Customer">
                      <div>
                        <strong>{e.name}</strong>
                        <span className="adm-sub"><a href={`tel:${e.phone}`}>{e.phone}</a></span>
                        {e.email && <span className="adm-sub"><a href={`mailto:${e.email}`}>{e.email}</a></span>}
                      </div>
                    </td>
                    <td data-label="Service">{e.service || "—"}</td>
                    <td data-label="Created on" className="nowrap">{e.received}</td>
                    <td data-label="Follow up">
                      <div className="adm-follow">
                        <select
                          className={`adm-status ${statusInfo(e.status).tone}`}
                          aria-label={`Status of ${e.name}'s enquiry`}
                          value={e.status}
                          disabled={pending}
                          onChange={(ev) => saveStatus(e.id, ev.target.value)}
                        >
                          {ENQUIRY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                        {e.notes && <div className="adm-note-text">{e.notes}</div>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="adm-empty">
            {search || filter !== "all"
              ? "No enquiries match."
              : "No enquiries yet."}
          </p>
        )}
      </section>
    </>
  );
}
