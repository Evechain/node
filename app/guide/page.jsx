import Link from "next/link";
import { ArrowRight, CheckCircle2, Cloud, Server, ShieldCheck, Activity } from "lucide-react";
import PageHeading from "../components/page-heading";
import SectionHeading from "../components/section-heading";

export const metadata = { title: "How node deployment works" };

const steps = [
  { icon: Cloud, title: "Choose a cloud provider", description: "A cloud provider rents you an always-on server connected to the internet. Use your own account, approve the machine and pay that provider directly." },
  { icon: ShieldCheck, title: "Connect your cloud account", description: "For currently supported providers, supply a narrowly scoped API token. Evechain checks access and loads available regions and machine types. The token is used for that request only and is not saved." },
  { icon: Server, title: "Review the server options", description: "The provider returns available region, CPU, memory, storage and pricing information. A real deployment must show the chosen machine and expected charges before requesting approval." },
  { icon: CheckCircle2, title: "Evechain configures the node", description: "The deployment controller is designed to create the VM in your account, install pinned software, verify shared Beta genesis and bootstrap peers, then start a non-signing node." },
  { icon: Activity, title: "Monitor your node", description: "The dashboard is designed to report host setup, node startup, peer connectivity and synchronization. Existing operators can use the separate Node Agent console." }
];

const questions = [
  ["Do I need to know Linux?", "No. Automating host setup is the purpose of this service. Manual Node Agent installation remains available for operators and maintainers."],
  ["Who pays for the server?", "You pay your selected cloud provider directly for compute, storage, public IP, network usage and applicable taxes."],
  ["Do I need every provider’s API?", "No. Connect only the one provider you choose. Its scoped API token is not an Evechain API key."],
  ["Can I create a public Beta node right now?", "Not yet. Provider account inspection and live catalogues are available, but VM creation remains locked until the independent Beta launch publishes and verifies the canonical network package."]
];

export default function GuidePage() {
  return (
    <main id="main-content" className="mx-auto max-w-7xl px-4 pb-12 pt-12 sm:px-6 lg:px-8 lg:pt-16">
      <PageHeading eyebrow="Getting started" title="From cloud account to network node." description="You choose the infrastructure and approve provider costs. Evechain’s guided service is designed to take care of the technical work required to join the shared network." />
      <section className="grid gap-4 lg:grid-cols-2">
        {steps.map((item, index) => {
          const Icon = item.icon;
          return <article key={item.title} className="flex gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700"><Icon size={19} /></span>
            <div><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-blue-700">Step {String(index + 1).padStart(2, "0")}</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950">{item.title}</h2><p className="mt-2 text-sm leading-7 text-slate-600">{item.description}</p></div>
          </article>;
        })}
      </section>

      <section className="py-20">
        <SectionHeading eyebrow="Questions and answers" title="Know what happens before you connect." description="Checking an account is separate from creating a paid server. There is no hidden VM charge during provider inspection." />
        <div className="grid gap-3 md:grid-cols-2">
          {questions.map(([question, answer]) => <details key={question} className="group rounded-xl border border-slate-200 bg-white p-5 open:border-blue-200">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-slate-900">{question}<span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 transition group-open:rotate-45">+</span></summary>
            <p className="mt-4 border-t border-slate-100 pt-4 text-sm leading-7 text-slate-600">{answer}</p>
          </details>)}
        </div>
      </section>

      <section className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-blue-100 bg-blue-50 p-6 sm:p-8 lg:flex-row lg:items-center">
        <div className="max-w-2xl"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Important before deployment</p><h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">A verified cloud account is not yet a deployed node.</h2><p className="mt-3 text-sm leading-7 text-slate-600">The service will not create a billable VM until the shared Beta network identity, approved peers, software releases and automated provider lifecycle are all verifiable.</p></div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <Link href="/deploy" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 text-sm font-bold text-white hover:bg-slate-800">Review providers <ArrowRight size={15} /></Link>
          <Link href="/status" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Live status</Link>
        </div>
      </section>
    </main>
  );
}
