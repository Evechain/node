import Link from "next/link";
import { ArrowRight, CheckCircle2, Cloud, Server, ShieldCheck, Activity } from "lucide-react";
import PageHeading from "../components/page-heading";
import SectionHeading from "../components/section-heading";

export const metadata={title:"How node deployment works"};
const steps=[
 {icon:Cloud,title:"Choose a cloud provider",description:"A cloud provider rents you an always-on server connected to the internet. Use your own account, approve the machine and pay that provider directly."},
 {icon:ShieldCheck,title:"Connect your cloud account",description:"For currently supported providers, supply a narrowly scoped API token. Evechain checks access and loads available regions and machine types. The token is used for that request only and is not saved."},
 {icon:Server,title:"Review the server options",description:"The provider returns available region, CPU, memory, storage and pricing information. A real deployment must show the chosen machine and expected charges before requesting approval."},
 {icon:CheckCircle2,title:"Evechain configures the node",description:"The deployment controller is designed to create the VM in your account, install pinned software, verify shared Beta genesis and bootstrap peers, then start a non-signing node."},
 {icon:Activity,title:"Monitor your node",description:"The dashboard is designed to report host setup, node startup, peer connectivity and synchronization. Existing operators can use the separate Node Agent console."}
];
const questions=[
 ["Do I need to know Linux?","No. Automating host setup is the purpose of this service. Manual Node Agent installation remains available for operators and maintainers."],
 ["Who pays for the server?","You pay your selected cloud provider directly for compute, storage, public IP, network usage and applicable taxes."],
 ["Do I need every provider’s API?","No. Connect only the one provider you choose. Its scoped API token is not an Evechain API key."],
 ["Can I create a public Beta node right now?","Not yet. Provider account inspection and live catalogues are available, but VM creation remains locked until the independent Beta launch publishes and verifies the canonical network package."]
];
export default function GuidePage(){
 return <main id="main-content" className="mx-auto max-w-[1440px] px-5 pb-12 pt-12 sm:px-8 lg:px-12 lg:pt-16">
  <PageHeading eyebrow="Getting started" title="From cloud account to network node." description="You choose the infrastructure and approve provider costs. Evechain’s guided service is designed to take care of the technical work required to join the shared network."/>
  <section className="divide-y divide-slate-200 border-y border-slate-200">
   {steps.map((item,index)=>{const Icon=item.icon;return <article key={item.title} className="grid gap-4 py-6 md:grid-cols-[56px_minmax(0,1fr)_minmax(0,1.2fr)] md:items-start md:gap-7">
    <span className="text-xs font-semibold tabular-nums text-blue-700">{String(index+1).padStart(2,"0")}</span>
    <h2 className="flex items-center gap-3 font-display text-xl font-semibold tracking-tight text-slate-950"><Icon size={19} className="shrink-0 text-slate-400"/>{item.title}</h2>
    <p className="text-sm leading-7 text-slate-600">{item.description}</p>
   </article>;})}
  </section>
  <section className="py-20">
   <SectionHeading eyebrow="Questions and answers" title="Know what happens before you connect." description="Checking an account is separate from creating a paid server. There is no hidden VM charge during provider inspection."/>
   <div className="divide-y divide-slate-200 border-y border-slate-200">
    {questions.map(([question,answer])=><details key={question} className="group py-5">
     <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-slate-900">{question}<span className="text-xl font-light text-slate-400 transition group-open:rotate-45">+</span></summary>
     <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-600">{answer}</p>
    </details>)}
   </div>
  </section>
  <section className="flex flex-col items-start justify-between gap-6 border-y border-blue-200 bg-blue-50/60 py-8 sm:py-10 lg:flex-row lg:items-center">
   <div className="max-w-2xl"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Important before deployment</p><h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-950">A verified cloud account is not yet a deployed node.</h2><p className="mt-3 text-sm leading-7 text-slate-600">The service will not create a billable VM until the shared Beta network identity, approved peers, software releases and automated provider lifecycle are all verifiable.</p></div>
   <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
    <Link href="/deploy" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-slate-950 px-5 text-sm font-semibold text-white hover:bg-slate-800">Review providers <ArrowRight size={15}/></Link>
    <Link href="/status" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Live status</Link>
   </div>
  </section>
 </main>;
}