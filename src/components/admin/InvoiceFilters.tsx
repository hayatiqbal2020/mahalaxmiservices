"use client";

import { INVOICE_STATUSES, invoiceListHref } from "@/lib/invoice";
import { Icon } from "./AdminShell";
import { useListFilters } from "./useListFilters";

export default function InvoiceFilters({ query }: { query: { q: string; status: string; page: number } }) {
  const { text, pending, go, onType } = useListFilters(query, invoiceListHref);
  return (
    <form className="adm-filters q-filters" role="search" aria-busy={pending} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      <label className="adm-find">
        <Icon name="search" size={16} />
        <input type="search" aria-label="Search by number, name or phone" placeholder="Search number, name or phone" value={text} maxLength={80} onChange={(e) => onType(e.target.value)} />
      </label>
      <select aria-label="Status" value={query.status} onChange={(e) => go({ status: e.target.value })}>
        <option value="">All</option>
        <option value="unpaid">All unpaid</option>
        <option value="refund">To be refunded</option>
        {INVOICE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </form>
  );
}
