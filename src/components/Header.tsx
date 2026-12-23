"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

export default function Header() {
  const [open, setOpen] = useState(false);

  return (
    <header>
      <div className="container nav">
        <Link href="/#home" className="logo">
          <Image src="/icons/logo-horizontal.svg" alt="Mahalaxmi Services" width={181} height={50} loading="eager" />
        </Link>
        <ul
          className={`nav-links${open ? " open" : ""}`}
          id="navLinks"
          onClick={() => setOpen(false)}
        >
          <li><Link href="/#home">Home</Link></li>
          <li><Link href="/#about">About</Link></li>
          <li><Link href="/#services">Services</Link></li>
          <li><Link href="/#products">Products</Link></li>
          <li><Link href="/#why">Why Us</Link></li>
          <li><Link href="/#faq">FAQ</Link></li>
          <li><a href="#contact" className="btn btn-primary">Get Free Quote</a></li>
        </ul>
        <button
          className={`menu-btn${open ? " open" : ""}`}
          id="menuBtn"
          aria-label="Open menu"
          onClick={() => setOpen((o) => !o)}
        ><span></span><span></span><span></span></button>
      </div>
    </header>
  );
}
