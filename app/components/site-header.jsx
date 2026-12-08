"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const links = [
  { href: "/", label: "Overview" },
  { href: "/deploy", label: "Deploy a node" },
  { href: "/guide", label: "How it works" },
  { href: "/status", label: "Service status" }
];

export default function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return <header className="site-header"><div className="site-header-inner">
    <Link className="brand" href="/" aria-label="Evechain home" onClick={() => setOpen(false)}>
      <img src="/evechain-mark.svg" width="34" height="34" alt="" />
      <span><strong>EVECHAIN</strong><small>NODE SERVICES</small></span>
    </Link>
    <button className="menu-toggle" type="button" aria-expanded={open} aria-controls="primary-navigation" onClick={() => setOpen(!open)}>
      <span className="sr-only">Toggle navigation</span><i /><i />
    </button>
    <nav id="primary-navigation" className={"site-nav" + (open ? " is-open" : "")} aria-label="Primary navigation">
      {links.map(item => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setOpen(false)}>{item.label}</Link>)}
      <Link className="console-link" href="/console.html">Operator console <span aria-hidden="true">↗</span></Link>
    </nav>
  </div></header>;
}
