import DeployWizard from "../components/deploy-wizard";
import FreeVpsDirectory from "../components/free-vps-directory";
import PageHeading from "../components/page-heading";

export const metadata={title:"Deploy a node"};

export default function DeployPage(){
 return <main id="main-content" className="mx-auto max-w-[1440px] px-5 pb-8 pt-12 sm:px-8 lg:px-12 lg:pt-16">
  <PageHeading eyebrow="Node deployment" title="Choose where your node will run." description="Connect one cloud account you control, inspect its live server options and review network readiness. Your provider bills you directly."/>
  <DeployWizard/>
  <FreeVpsDirectory/>
 </main>;
}
