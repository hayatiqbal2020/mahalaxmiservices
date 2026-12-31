"use client";

import { creditListHref } from "@/lib/credit";
import { Icon } from "./AdminShell";
import { useListFilters } from "./useListFilters";

export default function CreditFilters({ query }: { query: { q: string; page: number } }) {
  const { text, pending, go, onType } = useListFilters(query, creditListHref);
  return (
    <form className="adm-filters c-filters" role="search" aria-busy={pending} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      <label className="adm-find">
        <Icon name="search" size={16} />
        <input type="search" aria-label="Search by credit note, invoice, name or phone" placeholder="Search credit note, invoice, name or phone" value={text} maxLength={80} onChange={(e) => onType(e.target.value)} />
      </label>
    </form>
  );
}
