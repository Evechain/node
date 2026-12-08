import FreeVpsDirectory from "../components/free-vps-directory";
import PageHeading from "../components/page-heading";

export const metadata={title:"Cloud providers"};

export default function ProvidersPage(){
  return <main id="main-content" className="mx-auto max-w-[1440px] px-5 pb-10 pt-12 sm:px-8 lg:px-12 lg:pt-16">
    <PageHeading eyebrow="Infrastructure directory" title="Find and connect your VPS." description="Compare supported cloud providers, find free-tier and trial allowances, and connect the account you control. Only providers with an Evechain adapter appear here."/>
    <FreeVpsDirectory/>
  </main>;
}
