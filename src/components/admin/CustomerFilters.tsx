"use client";

import { customerListHref } from "@/lib/customer";
import { Icon } from "./AdminShell";
import { useListFilters } from "./useListFilters";

export default function CustomerFilters({ query }: { query: { q: string; page: number } }) {
  const { text, pending, go, onType } = useListFilters(query, customerListHref);
  return (
    <form className="adm-filters c-filters" role="search" aria-busy={pending} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      <label className="adm-find">
        <Icon name="search" size={16} />
        <input type="search" aria-label="Search by name, company, phone or GSTIN" placeholder="Search name, company, phone or GSTIN" value={text} maxLength={80} onChange={(e) => onType(e.target.value)} />
      </label>
    </form>
  );
}
