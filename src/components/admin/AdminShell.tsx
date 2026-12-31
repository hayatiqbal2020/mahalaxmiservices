"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, useEffect, useRef, useState } from "react";
import { logout } from "@/app/admin/actions";
import LogoMark from "@/components/LogoMark";

const ICONS = {
  dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  person: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  enquiry: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  box: "M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  quote: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5",
  rupee: "M6 4h12M6 8.5h12M6 4h4a4.5 4.5 0 0 1 0 9H6l7 7",
  receipt: "M5 3v18l2.5-1.5L10 21l2-1.5 2 1.5 2.5-1.5L19 21V3zM9 8h6M9 12h6",
  gear: "M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  menu: "M4 6h16M4 12h16M4 18h16",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  logout: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3",
  arrow: "M5 12h14M13 6l6 6-6 6",
  plus: "M12 5v14M5 12h14",
  edit: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
  key: "M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4",
  userOff: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M17 8l5 5M22 8l-5 5",
  userOn: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 11l2 2 4-4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22",
  close: "M18 6L6 18M6 6l12 12",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6",
  whatsapp: "M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9zM9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1",
  share: "M4 12v8h16v-8M16 6l-4-4-4 4M12 2v13",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  accept: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 12l3 3 5-6",
  reject: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9l-6 6M9 9l6 6",
  revise: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  credit: "M5 3v18l2.5-1.5L10 21l2-1.5 2 1.5 2.5-1.5L19 21V3zM9 11h6",
  files: "M15 2H8v14h12V7zM15 2v5h5M4 7v15h12",
  chevron: "M6 9l6 6 6-6",
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]}></path>
    </svg>
  );
}

const GROUPS = [
  { heading: "OVERVIEW", items: [{ href: "/admin/dashboard", label: "Dashboard", icon: "dashboard" as const }] },
  {
    heading: "MANAGE",
    items: [
      { href: "/admin/users", label: "Users", icon: "users" as const },
      { href: "/admin/enquiries", label: "Enquiry", icon: "enquiry" as const },
      { href: "/admin/products", label: "Products & Services", icon: "box" as const },
      { href: "/admin/quotations", label: "Quotations", icon: "quote" as const },
    ],
  },
  {
    heading: "BILLING",
    items: [
      { href: "/admin/invoices", label: "Invoices", icon: "receipt" as const },
      { href: "/admin/payments", label: "Payments", icon: "rupee" as const },
      { href: "/admin/credit-notes", label: "Credit Notes", icon: "credit" as const },
      { href: "/admin/customers", label: "Customers", icon: "person" as const },
    ],
  },
];
const SEARCHABLE: Record<string, string> = {
  "/admin/users": "users",
  "/admin/enquiries": "enquiries",
};

// The search box in the top bar filters the list on the current page.
const SearchContext = createContext("");
export const useAdminSearch = () => use(SearchContext).trim().toLowerCase();

export default function AdminShell({
  user,
  children,
}: {
  user: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false); // phone: menu slid in
  const [hidden, setHidden] = useState(false); // desktop: menu tucked away
  const [clicked, setClicked] = useState({ from: pathname, href: "" });
  const current = clicked.from === pathname && clicked.href ? clicked.href : pathname; // highlight follows the click at once
  const [query, setQuery] = useState({ path: pathname, text: "" });
  const search = query.path === pathname ? query.text : ""; // a new page starts with an empty search
  const input = useRef<HTMLInputElement>(null);
  const searchable = SEARCHABLE[pathname];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && input.current) {
        e.preventDefault();
        input.current.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggleMenu() {
    if (window.matchMedia("(max-width: 900px)").matches) setOpen((o) => !o);
    else setHidden((h) => !h);
  }

  return (
    <div className={`adm-shell${hidden ? " menu-hidden" : ""}`}>
      {open && <button type="button" className="adm-scrim" aria-label="Close menu" onClick={() => setOpen(false)}></button>}
      <aside className={`adm-side${open ? " open" : ""}`}>
        <Link href="/admin/dashboard" className="adm-brand" onClick={() => setOpen(false)}>
          <span className="adm-mark"><LogoMark size={26} /></span>
          <span className="adm-brand-name">Mahalaxmi Admin<small>FIRE SAFETY CONTROL</small></span>
        </Link>
        <nav className="adm-nav">
          {GROUPS.map((g) => (
            <div className="adm-nav-group" key={g.heading}>
              <p className="adm-nav-heading">{g.heading}</p>
              {g.items.map((m) => {
                const on = current.startsWith(m.href);
                return (
                  <Link key={m.href} href={m.href} className={`adm-nav-item${on ? " on" : ""}`} aria-current={on ? "page" : undefined} onClick={() => { setClicked({ from: pathname, href: m.href }); setOpen(false); }}>
                    <Icon name={m.icon} />
                    <span>{m.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="adm-side-foot">
          <Link href="/" className="adm-site-link"><Icon name="arrow" size={15} />View website</Link>
          <small>Mahalaxmi Services · Admin</small>
        </div>
      </aside>

      <div className="adm-col">
        <header className="adm-top">
          <button type="button" className="adm-icon-btn" aria-label="Toggle menu" onClick={toggleMenu}><Icon name="menu" size={22} /></button>
          {searchable && (
            <label className="adm-search">
              <Icon name="search" size={17} />
              <input
                ref={input}
                type="search"
                aria-label={`Search ${searchable}`}
                placeholder={`Search ${searchable}...`}
                value={search}
                onChange={(e) => setQuery({ path: pathname, text: e.target.value })}
              />
              <kbd>⌘ K</kbd>
            </label>
          )}
          <div className="adm-top-actions">
            <span className="adm-top-divider"></span>
            {user}
            <form action={logout}>
              <button type="submit" className="adm-icon-btn" aria-label="Log out" title="Log out"><Icon name="logout" size={19} /></button>
            </form>
          </div>
        </header>
        <main className="adm-main">
          <SearchContext value={search}>{children}</SearchContext>
        </main>
      </div>
    </div>
  );
}
