import DeployWizard from "../components/deploy-wizard";
import PageHeading from "../components/page-heading";

export const metadata={title:"Connect a cloud provider"};

export default function DeployPage(){
 return <main id="main-content" className="mx-auto max-w-[1440px] px-5 pb-8 pt-12 sm:px-8 lg:px-12 lg:pt-16">
  <PageHeading eyebrow="Provider connection" title="Connect your cloud account." description="Choose a provider from the VPS directory, verify your credentials and inspect the resources available to your account. Your provider bills you directly."/>
  <DeployWizard/>
 </main>;
}
