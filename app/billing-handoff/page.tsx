import { BillingHandoffConsumer } from "@/components/subscriptions/BillingHandoffConsumer";

export const metadata = {
  robots: { index: false, follow: false },
};

export default function BillingHandoffPage() {
  return <BillingHandoffConsumer />;
}
