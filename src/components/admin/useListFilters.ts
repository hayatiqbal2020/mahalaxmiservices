import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

const tidy = (v: string) => v.replace(/\s+/g, " ").trim();

// Search box and filters that live in the page address, so the Back button and
// a reload keep them. `hrefOf` builds the address from the filters.
export function useListFilters<Q extends { q: string; page: number }>(query: Q, hrefOf: (query: Q) => string) {
  const router = useRouter();
  const [text, setText] = useState(query.q);
  const [seen, setSeen] = useState(query.q);
  const [sent, setSent] = useState(query.q);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The address changed some other way (Back button, Clear): show its search.
  if (query.q !== seen) {
    setSeen(query.q);
    if (query.q !== sent) setText(query.q);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  function go(change: Partial<Q>) {
    clearTimeout(timer.current);
    const next = { ...query, q: tidy(text), ...change, page: 1 };
    setSent(next.q);
    startTransition(() => router.replace(hrefOf(next), { scroll: false }));
  }
  function onType(value: string) {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ q: tidy(value) } as Partial<Q>), 350);
  }
  return { text, pending, go, onType };
}
