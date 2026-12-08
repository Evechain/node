import FreeVpsDirectory from "../components/free-vps-directory";
import PageHeading from "../components/page-heading";
import ProviderConnectionsPanel from "../components/provider-connections-panel";

export const metadata={title:"Cloud providers"};

export default function ProvidersPage(){
  return <main id="main-content" className="mx-auto max-w-[1440px] px-5 pb-10 pt-12 sm:px-8 lg:px-12 lg:pt-16">
    <PageHeading eyebrow="Infrastructure directory" title="Find and connect compute." description="Compare supported VPS providers and hosted compute services, find free-tier and trial allowances, and connect the account you control. Kaggle notebook sessions are listed separately from persistent VPS hosting."/>
    <ProviderConnectionsPanel/>
    <FreeVpsDirectory/>
  </main>;
}
