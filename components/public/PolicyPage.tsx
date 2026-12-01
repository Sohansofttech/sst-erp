import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./policy-page.module.css";

export const companyDetails = {
  name: "SOHANSOFT TECHNOLOGIES PRIVATE LIMITED",
  address: "Koramangala, Bangalore, Karnataka, India",
  email: "info@sohansoft.in",
  phone: "08047289513",
  supportHours: "Monday to Saturday, 10:00 AM to 7:00 PM",
};

export function PolicyContact() {
  return (
    <aside className={styles.contactCard} aria-label="Company contact details">
      <h2>Company and support details</h2>
      <p className={styles.companyName}>{companyDetails.name}</p>
      <p>{companyDetails.address}</p>
      <p>
        Email: <a href={`mailto:${companyDetails.email}`}>{companyDetails.email}</a>
      </p>
      <p>
        Phone: <a href={`tel:+91${companyDetails.phone}`}>{companyDetails.phone}</a>
      </p>
      <p>Support Hours: {companyDetails.supportHours}</p>
    </aside>
  );
}

export function PolicyNotice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className={styles.notice} role="note">
      <h2>{title}</h2>
      {children}
    </aside>
  );
}

export function PolicyPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" aria-label="Sohan Soft Tech home">
          SOHAN SOFT TECH
        </Link>
        <nav className={styles.nav} aria-label="Legal and support pages">
          <Link href="/privacy-policy">Privacy</Link>
          <Link href="/terms-and-conditions">Terms</Link>
          <Link href="/refund-cancellation">Refunds</Link>
          <Link href="/contact">Contact</Link>
        </nav>
      </header>
      <div className={styles.hero}>
        <p className={styles.kicker}>SST-ERP Legal & Support</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className={styles.layout}>
        <article className={styles.article}>{children}</article>
        <PolicyContact />
      </div>
      <footer className={styles.footer}>
        <span>&copy; 2026 SOHANSOFT TECHNOLOGIES PRIVATE LIMITED</span>
        <nav aria-label="Footer legal links">
          <Link href="/privacy-policy">Privacy Policy</Link>
          <Link href="/terms-and-conditions">Terms &amp; Conditions</Link>
          <Link href="/refund-cancellation">Refund &amp; Cancellation</Link>
          <Link href="/contact">Contact Us</Link>
        </nav>
      </footer>
    </main>
  );
}
