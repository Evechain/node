import Link from "next/link";
export const metadata={title:"How node deployment works"};
const steps=[
["Choose a cloud provider","A cloud provider rents you an always-on server connected to the internet. You use your own provider account, approve the machine and pay that provider directly. You do not need to own a physical server."],
["Connect your cloud account","For the providers currently supported by the portal, provide a narrowly scoped API token. Evechain checks your account and loads its current regions and machine types. The account-check token is used for that request only and is not saved."],
["Review the server","The provider returns available regions, CPU, memory, storage and pricing. A real deployment will show the selected server and expected charges before asking you to approve creation."],
["Evechain configures the node","The deployment controller is designed to create the VM in your account, install Linux packages, deploy pinned Evechain software, verify the shared Beta genesis and bootstrap peers, then start a non-signing node."],
["Monitor the node","The deployment dashboard will report server setup, node startup, peer connectivity and synchronization. Existing operators can already use the separate Node Agent console."]
];
export default function GuidePage(){
 return <main id="main-content" className="page-wrap">
  <header className="page-heading"><p className="eyebrow">GETTING STARTED</p><h1>What happens when you create a node?</h1><p>You choose the cloud account and machine. Evechain’s intended service handles the technical setup, so a new participant does not have to configure Linux or install the node manually.</p></header>
  <section className="guide-list">{steps.map(([title,text],i)=><article className="guide-step" key={title}><span className="step-number">{String(i+1).padStart(2,"0")}</span><div><h2>{title}</h2><p>{text}</p></div></article>)}</section>
  <section className="section"><div className="section-heading"><p className="eyebrow">COMMON QUESTIONS</p><h2>Before you start</h2></div>
   <div className="faq-grid">
    <article className="faq-item"><h3>Do I need to know Linux?</h3><p>No. Automating the host setup is the purpose of this service. Manual Node Agent installation is for existing operators and maintainers.</p></article>
    <article className="faq-item"><h3>Who pays for the server?</h3><p>You pay the selected cloud provider directly for its server, storage, public IP and network usage.</p></article>
    <article className="faq-item"><h3>Do I need every provider’s API?</h3><p>No. You only connect the one provider you choose. The account check uses that provider’s token; it is not an Evechain API key.</p></article>
    <article className="faq-item"><h3>Can I deploy to public Beta today?</h3><p>Provider account checks and live catalogues are available. Server creation remains locked until the independent Beta launch publishes the canonical genesis, verified seed peers and exact software pins.</p></article>
   </div>
  </section>
  <div className="callout">A verified cloud account is not yet a deployed node. The service will not charge for a new VM until it can finish the complete, verified Beta setup.</div>
  <section className="section"><div className="actions"><Link className="button-link button-primary" href="/deploy">Review cloud providers</Link><Link className="button-link button-secondary" href="/status">Check live service status</Link></div></section>
 </main>;
}
