import ServiceStatus from "../components/service-status";
import PageHeading from "../components/page-heading";

export const metadata = { title: "Network status" };

export default function StatusPage() {
  return (
    <main id="main-content" className="mx-auto max-w-7xl px-4 pb-12 pt-12 sm:px-6 lg:px-8 lg:pt-16">
      <PageHeading eyebrow="Network operations" title="Know what is ready. Know what is gated." description="Live service signals from the deployment controller, separated by the actual capabilities they represent." />
      <ServiceStatus />
    </main>
  );
}
