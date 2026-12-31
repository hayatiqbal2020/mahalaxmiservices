"use client";

import { METHODS, PAYMENT_STATES, paymentListHref } from "@/lib/payment";
import { Icon } from "./AdminShell";
import { useListFilters } from "./useListFilters";

export default function PaymentFilters({ query }: { query: { q: string; method: string; status: string; page: number } }) {
  const { text, pending, go, onType } = useListFilters(query, paymentListHref);
  return (
    <form className="adm-filters r-filters" role="search" aria-busy={pending} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      <label className="adm-find">
        <Icon name="search" size={16} />
        <input type="search" aria-label="Search by receipt, invoice, name, phone or reference" placeholder="Search receipt, invoice, name or phone" value={text} maxLength={80} onChange={(e) => onType(e.target.value)} />
      </label>
      <select aria-label="Paid by" value={query.method} onChange={(e) => go({ method: e.target.value })}>
        <option value="">All methods</option>
        {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
      </select>
      <select aria-label="Status" value={query.status} onChange={(e) => go({ status: e.target.value })}>
        <option value="">All</option>
        {PAYMENT_STATES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </form>
  );
}
