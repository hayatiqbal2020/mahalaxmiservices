"use client";

import { PRODUCT_CATEGORIES, PRODUCT_SORTS, PRODUCT_TYPES, productListHref, type ProductQuery } from "@/lib/product";
import { Icon } from "./AdminShell";
import { useListFilters } from "./useListFilters";

// Search, filters and sorting above the list.
export default function ProductFilters({ query }: { query: ProductQuery }) {
  const { text, pending, go, onType } = useListFilters(query, productListHref);

  return (
    <form className="adm-filters" role="search" aria-busy={pending} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      <label className="adm-find">
        <Icon name="search" size={16} />
        <input type="search" aria-label="Search by name, size or HSN/SAC" placeholder="Search name, size or HSN/SAC" value={text} maxLength={80} onChange={(e) => onType(e.target.value)} />
      </label>
      <select aria-label="Type" value={query.type} onChange={(e) => go({ type: e.target.value })}>
        <option value="">All types</option>
        {PRODUCT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      <select aria-label="Category" value={query.category} onChange={(e) => go({ category: e.target.value })}>
        <option value="">All categories</option>
        {PRODUCT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <select aria-label="Status" value={query.status} onChange={(e) => go({ status: e.target.value })}>
        <option value="">Any status</option>
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
      </select>
      <select aria-label="Sort by" value={query.sort} onChange={(e) => go({ sort: e.target.value })}>
        {PRODUCT_SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </form>
  );
}
