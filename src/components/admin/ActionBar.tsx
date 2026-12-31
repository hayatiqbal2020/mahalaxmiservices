"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "./AdminShell";

export type Action = {
  label: string; icon: IconName;
  tone?: "primary" | "danger";
  disabled?: boolean;
} & ({ href: string; download?: boolean; onClick?: never } | { onClick: () => void; href?: never; download?: never });

const MORE_WIDTH = 46; // the arrow button

function ActionButton({ action: a, className, before }: { action: Action; className: string; before?: () => void }) {
  const inside = <><Icon name={a.icon} size={14} /><span>{a.label}</span></>;
  if (a.href === undefined)
    return <button type="button" className={className} disabled={a.disabled} onClick={() => { before?.(); a.onClick(); }}>{inside}</button>;
  // A file is a plain link: it must not be opened as a page of the admin panel.
  if (a.download) return <a href={a.href} className={className} onClick={before}>{inside}</a>;
  return <Link href={a.href} className={className} onClick={before}>{inside}</Link>;
}

const buttonClass = (a: Action) => `btn ${a.tone === "primary" ? "btn-primary" : a.tone === "danger" ? "btn-danger-plain" : "btn-plain"}`;

// One row of joined buttons, most important first. Those that do not fit the
// screen move into a menu behind the arrow at the end.
export default function ActionBar({ actions }: { actions: Action[] }) {
  const menuId = useId();
  const bar = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(actions.length);

  // The ruler is an unseen copy with every button in it. It is measured again
  // when the space changes, and when a button is added or its text changes.
  useEffect(() => {
    if (!bar.current || !ruler.current) return;
    let lastSpace = 0;
    const observer = new ResizeObserver(() => {
      if (!bar.current || !ruler.current) return;
      const space = bar.current.clientWidth;
      if (!space) return; // the page is hidden
      if (space !== lastSpace) menu.current?.hidePopover(); // it would be in the wrong place
      lastSpace = space;
      const widths = [...ruler.current.children].map((b) => b.getBoundingClientRect().width);
      let count = widths.length;
      if (widths.reduce((sum, w) => sum + w, 0) > space) {
        let used = MORE_WIDTH;
        count = widths.findIndex((w) => (used += w) > space);
      }
      setFits(Math.max(count, 1));
    });
    observer.observe(bar.current);
    observer.observe(ruler.current);
    return () => observer.disconnect();
  }, []);

  // Under the arrow, lined up with its right edge and never off the screen.
  function place() {
    if (!more.current || !menu.current) return;
    const at = more.current.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    menu.current.style.top = `${at.bottom + window.scrollY + 4}px`;
    menu.current.style.right = `${Math.min(width - at.right, width - 248)}px`;
  }

  const rest = actions.slice(fits);
  return (
    <div className="act-bar" ref={bar}>
      {actions.slice(0, fits).map((a) => <ActionButton key={a.icon} action={a} className={buttonClass(a)} />)}
      {rest.length > 0 && (
        <button ref={more} type="button" className="btn btn-plain act-more" popoverTarget={menuId} aria-label="More actions" title="More actions">
          <Icon name="chevron" size={16} />
        </button>
      )}
      <div ref={menu} id={menuId} popover="auto" className="act-menu" onBeforeToggle={(e) => { if (e.newState === "open") place(); }}>
        {rest.map((a) => (
          <ActionButton key={a.icon} action={a} className={`act-item${a.tone === "danger" ? " danger" : ""}`} before={() => menu.current?.hidePopover()} />
        ))}
      </div>
      <div className="act-ruler" ref={ruler} aria-hidden="true">
        {actions.map((a) => <span key={a.icon} className={buttonClass(a)}><Icon name={a.icon} size={14} /><span>{a.label}</span></span>)}
      </div>
    </div>
  );
}
