import type { Metadata } from "next";
import { PolicyPage } from "@/components/public/PolicyPage";

export const metadata: Metadata = {
  title: "Refund and Cancellation Policy | SST-ERP",
  description: "Founder-approved refund and cancellation policy for Sohan Soft Tech Educational ERP Software. Effective 01 December 2026.",
};

export default function RefundCancellationPage() {
  return (
    <PolicyPage title="Refund and Cancellation Policy" description="Sohan Soft Tech's Educational ERP Software refund, cancellation, and subscription terms.">
      <section>
        <h2>1. Introduction</h2>
        <p>Sohan Soft Tech provides Educational ERP Software and technology solutions to schools, colleges, academies, and other educational institutions.</p>
        <p>This Refund and Cancellation Policy defines the terms governing ERP purchases, subscription payments, refund requests, and cancellation restrictions.</p>
        <p>By purchasing or subscribing to our Educational ERP Software, the customer agrees to this policy.</p>
      </section>
      <section>
        <h2>2. Payment Policy</h2>
        <ul>
          <li>All ERP subscription and service payments must be made through authorized payment channels.</li>
          <li>Customers must carefully review their selected plan, pricing, features, and subscription duration before completing payment.</li>
          <li>Subscription payments must be made in advance.</li>
          <li>Applicable GST and other statutory taxes will be charged wherever applicable.</li>
          <li>Customers are responsible for ensuring that payment details are correct before completing a transaction.</li>
        </ul>
      </section>
      <section>
        <h2>3. Refund Policy</h2>
        <p>Sohan Soft Tech follows a strict refund policy for its Educational ERP Software.</p>
        <ul>
          <li>Refund requests must be raised within 7 calendar days from the date of purchase.</li>
          <li>Requests submitted after the 7-day period will not be accepted or considered.</li>
          <li>Raising a refund request within 7 days does not guarantee approval.</li>
          <li>All refund requests are subject to review, verification, and approval by Sohan Soft Tech.</li>
          <li>Once the 7-day refund request window has expired, the payment becomes non-refundable.</li>
          <li>No refunds will be provided for unused subscription periods, partial usage, change of mind, dissatisfaction with selected plans, or failure to use the ERP services.</li>
        </ul>
        <h3>Eligible Refund Situations</h3>
        <p>Refund requests may be considered only in the following exceptional circumstances:</p>
        <ol>
          <li><strong>Duplicate Payment:</strong> Multiple payments made for the same ERP subscription or invoice.</li>
          <li><strong>Failed Transaction:</strong> Payment successfully deducted from the customer's account but the ERP subscription was not activated.</li>
          <li><strong>Service Non-Delivery:</strong> Sohan Soft Tech is unable to provide the purchased ERP service due to reasons attributable to the company.</li>
        </ol>
        <p>Any approved refund will be processed through the original payment method wherever possible.</p>
      </section>
      <section>
        <h2>4. Cancellation Policy</h2>
        <p>All ERP purchases and subscriptions are final and cannot be cancelled once the payment has been successfully completed.</p>
        <ul>
          <li>Customers cannot request cancellation of an active ERP subscription after purchase.</li>
          <li>No cancellation will be accepted on the grounds of change of mind, incorrect plan selection, or non-utilization of the software.</li>
          <li>Subscription fees are non-transferable and cannot be adjusted against other accounts or institutions without written approval from Sohan Soft Tech.</li>
          <li>Discontinuation or non-usage of the ERP platform does not automatically terminate payment obligations already incurred.</li>
          <li>Sohan Soft Tech reserves the right to suspend or restrict ERP access in case of non-payment, misuse, or violation of service terms.</li>
        </ul>
      </section>
      <section>
        <h2>5. Setup, Implementation and Customization Charges</h2>
        <ul>
          <li>Installation, onboarding, configuration, data migration, training, and customization charges are non-refundable once the respective work has commenced.</li>
          <li>Custom development requests, additional modules, and feature enhancements cannot be refunded once development has started.</li>
          <li>Any separately agreed implementation terms will apply in addition to this policy.</li>
        </ul>
      </section>
      <section>
        <h2>6. Subscription Validity and Renewal</h2>
        <ul>
          <li>ERP subscriptions are valid for the duration of the plan purchased.</li>
          <li>Customers are responsible for monitoring their subscription validity and expiry dates.</li>
          <li>Renewal payments must be completed before or on the subscription expiry date to ensure uninterrupted access.</li>
          <li>Failure to renew may result in suspension or restricted access to the ERP platform.</li>
          <li>No refund or compensation will be provided for unused subscription days.</li>
        </ul>
      </section>
      <section>
        <h2>7. Refund Processing Timeline</h2>
        <ul>
          <li>Approved refund requests will generally be initiated within 7–10 business days after approval.</li>
          <li>Actual crediting timelines depend on the payment gateway and banking institution.</li>
          <li>Customers may be required to provide payment receipts, transaction IDs, and registered account details for verification.</li>
        </ul>
      </section>
      <section>
        <h2>8. Data and Account Closure</h2>
        <ul>
          <li>Customers are responsible for maintaining backups of their institutional data and downloading important reports.</li>
          <li>Upon subscription expiry or account closure, ERP access may be restricted.</li>
          <li>Data retention and deletion will be governed by applicable laws and the company's data retention policy.</li>
          <li>Customers may contact support for assistance with eligible data export requests.</li>
        </ul>
      </section>
      <section>
        <h2>9. Policy Violations and Service Termination</h2>
        <p>Sohan Soft Tech reserves the right to suspend or terminate services in cases involving:</p>
        <ul>
          <li>Fraudulent transactions or activities.</li>
          <li>Unauthorized access or misuse of the platform.</li>
          <li>Violation of agreed service terms.</li>
          <li>Activities affecting platform security, stability, or availability.</li>
        </ul>
        <p>Such suspension or termination does not automatically entitle the customer to a refund, subject to applicable law.</p>
      </section>
      <section>
        <h2>10. Contact Information</h2>
        <p>For refund-related queries, billing assistance, or technical support, please contact:</p>
        <p><strong>Sohan Soft Tech</strong></p>
        <p>Email: <a href="mailto:support@sohansoft.in">support@sohansoft.in</a></p>
        <p>Website: <a href="https://ssterp.in" target="_blank" rel="noreferrer">https://ssterp.in</a></p>
        <p>Refund requests must include:</p>
        <ul>
          <li>Institution name</li>
          <li>Registered email address</li>
          <li>Purchase date</li>
          <li>Payment transaction ID</li>
          <li>Reason for requesting a refund</li>
        </ul>
      </section>
      <section>
        <h2>11. Changes to This Policy</h2>
        <p>Sohan Soft Tech reserves the right to modify this policy when necessary. Updated versions will be published on the official website.</p>
      </section>
      <section>
        <h2>12. Acceptance</h2>
        <p>By purchasing or accessing the Educational ERP Software, the institution confirms that it has read, understood, and agreed to this Refund and Cancellation Policy.</p>
        <p><strong>Sohan Soft Tech</strong><br />Empowering Educational Institutions Through Technology.</p>
        <p><strong>Effective Date: 01 December 2026</strong></p>
      </section>
    </PolicyPage>
  );
}
