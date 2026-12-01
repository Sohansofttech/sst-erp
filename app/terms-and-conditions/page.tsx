import type { Metadata } from "next";
import { PolicyPage } from "@/components/public/PolicyPage";

export const metadata: Metadata = {
  title: "Terms & Conditions | SST-ERP",
  description: "Terms governing use of SST-ERP and institutional fee payments.",
};

export default function TermsAndConditionsPage() {
  return (
    <PolicyPage title="Terms & Conditions" description="Terms for authorised use of the SST-ERP platform and related institutional services.">
      <section>
        <h2>1. Services</h2>
        <p>SST-ERP provides institution administration, academic, student, guardian, teacher, communication, and fee-management software. Specific features depend on the institution&apos;s subscription, configuration, and enabled modules.</p>
      </section>
      <section>
        <h2>2. Account responsibilities</h2>
        <p>Users must provide accurate information, protect account credentials, use only authorised accounts and functions, and notify the institution or support team of suspected unauthorised access.</p>
      </section>
      <section>
        <h2>3. Institution responsibilities</h2>
        <p>Institutions are responsible for the accuracy of student records, fee structures, invoices, academic information, staff authorisations, institutional communications, and the business rules applicable to their users.</p>
      </section>
      <section>
        <h2>4. Student fee payments</h2>
        <p>Students may initiate online fee payments only for invoices assigned to their authorised institution and student account. Payable amounts are calculated from server-side invoice and verified-payment records.</p>
      </section>
      <section>
        <h2>5. Razorpay processing and verification</h2>
        <p>Where Razorpay Checkout is enabled, payment authorisation is handled through Razorpay. SST-ERP relies on server-side signature verification and provider capture status before recording a payment as successfully verified.</p>
      </section>
      <section>
        <h2>6. Invoices and receipts</h2>
        <p>An invoice remains subject to the institution&apos;s records. Receipts are available only after backend verification. Receipt information should be reviewed against the invoice and institution statement.</p>
      </section>
      <section>
        <h2>7. Failed or pending payments</h2>
        <p>A failed or pending payment does not reduce the outstanding invoice balance unless and until a capture and verification process is successfully recorded. Duplicate or later payment events are handled using server-side order and transaction records.</p>
      </section>
      <section>
        <h2>8. Refunds</h2>
        <p>Refund requests are subject to the institution&apos;s applicable fee rules and the <a href="/refund-cancellation">Refund &amp; Cancellation Policy</a>. SST-ERP does not guarantee a refund unless an authorised institution or payment administrator approves it.</p>
      </section>
      <section>
        <h2>9. Service availability and acceptable use</h2>
        <p>Service availability may be affected by maintenance, network, hosting, payment provider, or third-party service availability. Users must not misuse the platform, bypass authorisation, interfere with systems, attempt unauthorised access, or submit fraudulent records or payments.</p>
      </section>
      <section>
        <h2>10. Limitation of liability</h2>
        <p>To the extent permitted by law, SOHANSOFT TECHNOLOGIES PRIVATE LIMITED is not responsible for indirect or consequential losses arising from authorised or unauthorised third-party use, provider outages, inaccurate institution submissions, or circumstances outside reasonable control.</p>
      </section>
      <section>
        <h2>11. Changes and contact</h2>
        <p>These terms may be updated by publishing an updated version on this page. Questions may be sent to <a href="mailto:info@sohansoft.in">info@sohansoft.in</a> or call <a href="tel:+918047289513">08047289513</a> during Monday to Saturday, 10:00 AM to 7:00 PM.</p>
      </section>
    </PolicyPage>
  );
}
