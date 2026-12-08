import DeployWizard from "../components/deploy-wizard";
import PageHeading from "../components/page-heading";

export const metadata = { title: "Deploy a node" };

export default function DeployPage() {
  return (
    <main id="main-content" className="mx-auto max-w-7xl px-4 pb-6 pt-12 sm:px-6 lg:px-8 lg:pt-16">
      <PageHeading eyebrow="Node deployment" title="Choose where your node will run." description="Connect one cloud account you control, inspect its live server options and review network readiness. Your provider bills you directly." />
      <DeployWizard />
    </main>
  );
}
