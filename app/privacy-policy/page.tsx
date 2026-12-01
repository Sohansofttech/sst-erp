import type { Metadata } from "next";
import { PolicyPage, PolicyContact } from "@/components/public/PolicyPage";

export const metadata: Metadata = {
  title: "Privacy Policy | SST-ERP",
  description: "Privacy information for SOHANSOFT TECHNOLOGIES PRIVATE LIMITED and SST-ERP.",
};

export default function PrivacyPolicyPage() {
  return (
    <PolicyPage title="Privacy Policy" description="How SST-ERP handles institution, student, and payment-related information.">
      <section>
        <h2>1. Introduction</h2>
        <p>SOHANSOFT TECHNOLOGIES PRIVATE LIMITED operates SST-ERP. This policy explains how information is collected and handled when institutions, administrators, staff, students, guardians, and authorised users access the platform.</p>
        <PolicyContact />
      </section>
      <section>
        <h2>2. Information collected</h2>
        <p>We may process institution details, account information, student and admission records, academic records, attendance and fee records, contact details, communications, authentication records, and technical activity logs required to operate SST-ERP.</p>
      </section>
      <section>
        <h2>3. Student and institution information</h2>
        <p>Institution data is associated with the relevant institution account and tenant context. Student information is used only for services, records, communications, and fee transactions authorised for the institution and the applicable user role.</p>
      </section>
      <section>
        <h2>4. Purpose of collection</h2>
        <ul>
          <li>Provide academic, administrative, communication, and fee-management functions.</li>
          <li>Authenticate users and maintain account security.</li>
          <li>Record invoices, payments, receipts, support enquiries, and audit events.</li>
          <li>Operate, maintain, troubleshoot, and improve the platform.</li>
        </ul>
      </section>
      <section>
        <h2>5. Payment processing through Razorpay</h2>
        <p>Online fee payments are processed by Razorpay. Payment information submitted during checkout is handled under Razorpay&apos;s payment-processing controls. SST-ERP receives transaction and verification records needed to update invoices and generate receipts. We do not store Razorpay card or UPI credentials in SST-ERP.</p>
      </section>
      <section>
        <h2>6. Data sharing</h2>
        <p>Information may be shared with authorised institution personnel, service providers supporting hosting or payment processing, and competent authorities when required by applicable law or to protect the platform and users.</p>
      </section>
      <section>
        <h2>7. Data security</h2>
        <p>SST-ERP uses role-based access controls, tenant isolation, authentication controls, and server-side verification appropriate to the platform. No internet system can guarantee absolute security, and users should protect account credentials and promptly report suspected unauthorised access.</p>
      </section>
      <section>
        <h2>8. Retention</h2>
        <p>Information is retained for as long as needed for the relevant institutional purpose, fee and audit records, dispute handling, legal requirements, and legitimate account administration. Institutional administrators should review and approve any deletion or retention procedures applicable to their records.</p>
      </section>
      <section>
        <h2>9. Privacy requests and contact</h2>
        <p>Privacy, access, correction, and deletion requests may be sent to <a href="mailto:info@sohansoft.in">info@sohansoft.in</a> or by telephone at <a href="tel:+918047289513">08047289513</a>. Requests are handled during Monday to Saturday, 10:00 AM to 7:00 PM.</p>
      </section>
      <section>
        <h2>10. Policy updates</h2>
        <p>This policy may be updated to reflect platform, operational, or legal changes. The current version will be published on this page.</p>
      </section>
    </PolicyPage>
  );
}
