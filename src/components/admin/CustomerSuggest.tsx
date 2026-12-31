"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { suggestCustomers } from "@/app/admin/customer-actions";
import type { CustomerMatch } from "@/lib/customer";

export type LinkedCustomer = { id: number; name: string };
type Props = {
  name: string; phone: string; gstin: string;
  linked: LinkedCustomer | null;
  onPick: (customer: CustomerMatch) => void;
  onRemove: () => void;
};

// Under the name and phone boxes: customers you already have that look like the
// one being typed. Nothing is linked until one is chosen.
export default function CustomerSuggest({ name, phone, gstin, linked, onPick, onRemove }: Props) {
  const typed = JSON.stringify([phone, name, gstin]);
  const [found, setFound] = useState<{ typed: string; matches: CustomerMatch[] }>({ typed: "", matches: [] });
  const search = !linked && (phone.replace(/\D/g, "").length >= 10 || name.trim().length >= 3 || gstin.trim().length === 15);

  useEffect(() => {
    if (!search) return;
    let current = true;
    const timer = setTimeout(async () => {
      const [p, n, g] = JSON.parse(typed) as string[];
      const matches = await suggestCustomers(p, n, g).catch(() => []);
      if (current) setFound({ typed, matches });
    }, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [search, typed]);

  if (linked)
    return (
      <p className="wide c-linked">
        <span>Customer: <Link href={`/admin/customers/${linked.id}`} target="_blank">{linked.name}</Link></span>
        <button type="button" className="q-textbtn" onClick={onRemove}>Remove link</button>
      </p>
    );
  if (!search || !found.matches.length) return null;
  return (
    <div className="wide c-suggest" role="group" aria-label="Customers you already have" aria-busy={found.typed !== typed}>
      <p>Is this one of your customers?</p>
      {found.matches.map((c) => (
        <button key={c.id} type="button" onClick={() => onPick(c)}>
          <span><strong>{c.name}</strong>{c.company && ` · ${c.company}`}<small>{[c.phone, c.state].filter(Boolean).join(" · ")}</small></span>
          <b>{c.reason}</b>
        </button>
      ))}
    </div>
  );
}
