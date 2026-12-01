"use client";

import Link from "next/link";

export default function SupportError({ retry }: { error: unknown; retry: () => void }) {
  return <section className="sa-card sa-module-panel" role="alert">
    <h3>Unable to load support details</h3>
    <p className="sa-muted-copy">Please try again or return to the ticket list.</p>
    <div className="sa-action-row"><button type="button" className="sa-button sa-button-secondary" onClick={retry}>Try again</button><Link className="sa-small-link" href="/super-admin/support">Back to Support Management</Link></div>
  </section>;
}
