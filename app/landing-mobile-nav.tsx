"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import styles from "./landing.module.css";

export function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={styles.mobileMenuBtn}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X size={22} /> : <Menu size={22} />}
      </button>
      {open && (
        <div
          className={styles.mobileMenu}
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <nav>
            {(
              [
                ["#home", "Home"],
                ["#about", "About"],
                ["#services", "Solutions"],
                ["#erp", "SST-ERP"],
                ["#work", "Our Work"],
                ["#contact", "Contact"],
              ] as [string, string][]
            ).map(([href, label]) => (
              <Link key={href} href={href} onClick={() => setOpen(false)}>
                {label}
              </Link>
            ))}
          </nav>
          <div className={styles.mobileMenuActions}>
            <Link
              className={styles.buttonWarm}
              href="#erp"
              onClick={() => setOpen(false)}
            >
              Explore SST-ERP <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              className={styles.buttonDarkOutline}
              href="#contact"
              onClick={() => setOpen(false)}
            >
              Request a Demo
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
