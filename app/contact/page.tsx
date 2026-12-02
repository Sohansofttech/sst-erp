import type { Metadata } from "next";
import { PolicyPage } from "@/components/public/PolicyPage";

export const metadata: Metadata = {
  title: "Contact Us | SST-ERP",
  description: "Contact SOHANSOFT TECHNOLOGIES PRIVATE LIMITED for SST-ERP enquiries and support.",
};

export default function ContactPage() {
  return (
    <PolicyPage title="Contact Us" description="Use the appropriate support channel for institutional, student, or payment enquiries.">
      <section>
        <h2>SOHANSOFT TECHNOLOGIES PRIVATE LIMITED</h2>
        <p>Koramangala, Bangalore, Karnataka, India</p>
        <p>Email: <a href="mailto:info@sohansoft.in">info@sohansoft.in</a></p>
        <p>Phone: <a href="tel:+918047289513">08047289513</a></p>
        <p>Support Hours: Monday to Saturday, 10:00 AM to 7:00 PM</p>
      </section>
      <section>
        <h2>General enquiries</h2>
        <p>For general business, institution onboarding, demonstrations, and product enquiries, email <a href="mailto:info@sohansoft.in">info@sohansoft.in</a>.</p>
      </section>
      <section>
        <h2>Student payment support</h2>
        <p>For invoice or receipt questions, sign in to the Student Fees &amp; Receipts page and include the institution name, student admission number, invoice number, and receipt number if available.</p>
      </section>
      <section>
        <h2>Payment failure</h2>
        <p>If Razorpay reports a failed payment, confirm that the invoice remains outstanding before trying again. Do not repeat a payment until the previous status is verified.</p>
      </section>
      <section>
        <h2>Payment completed but not reflected</h2>
        <p>Send the Razorpay payment ID, Razorpay order ID, invoice number, amount, and payment date. Server verification and the Razorpay webhook determine final status.</p>
      </section>
      <section>
        <h2>Duplicate payment</h2>
        <p>Do not make another payment. Contact support with both transaction references and the invoice details for review.</p>
      </section>
      <section>
        <h2>Invoice and receipt enquiries</h2>
        <p>Contact the institution administration for invoice corrections or fee allocation questions. Contact SST-ERP support for receipt download or verified payment-record issues.</p>
      </section>
      <section>
        <h2>Refund-related enquiries</h2>
        <p>Refer to the <a href="/refund-cancellation">Refund &amp; Cancellation Policy</a>. For a specific request, contact the institution and copy SST-ERP support with the invoice and payment details.</p>
      </section>
      <section>
        <h2>Institution support</h2>
        <p>Institution administrators can contact <a href="mailto:info@sohansoft.in">info@sohansoft.in</a> for account, configuration, fee, and portal-support questions.</p>
      </section>
    </PolicyPage>
  );
}
