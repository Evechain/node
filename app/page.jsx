import Link from "next/link";
import { ArrowRight, Check, Cloud, ShieldCheck, Server, ClipboardCheck } from "lucide-react";
import LiveIndicator from "./components/live-indicator";
import HomeAvailability from "./components/home-availability";
import SectionHeading from "./components/section-heading";

const benefits = [
  { number: "01", title: "Use the cloud you trust", description: "Connect one supported provider account. Infrastructure remains in your account and your provider bills you directly.", href: "/deploy", action: "Explore providers" },
  { number: "02", title: "Skip manual server setup", description: "The service is designed to handle host preparation, pinned node software and verified Beta network configuration.", href: "/guide", action: "Understand the flow" },
  { number: "03", title: "Keep operations visible", description: "Follow deployment readiness in real time and use the Node Agent console to manage an existing operator host.", href: "/status", action: "View live status" }
];

export default function HomePage() {
  return (
    <main id="main-content">
      <section className="bg-slate-950 text-white">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_.95fr] lg:items-center lg:gap-16 lg:px-8 lg:py-24">
          <div className="max-w-3xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-200">
              <span className="size-1.5 rounded-full bg-emerald-400" /> Evechain Beta · Node services
            </div>
            <h1 className="max-w-3xl text-5xl font-semibold leading-[1.04] tracking-[-0.06em] sm:text-6xl lg:text-[4.5rem]">
              Your node. Your cloud. <span className="text-blue-300">Your control.</span>
            </h1>
            <p className="mt-7 max-w-2xl text-base leading-8 text-slate-300 sm:text-lg">
              Join the Evechain network using infrastructure you control. Choose a supported cloud provider, inspect your account and follow deployment readiness from one place.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link href="/deploy" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-slate-950 transition hover:bg-blue-50">Start node setup <ArrowRight size={16} /></Link>
              <Link href="/guide" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/20 px-6 text-sm font-semibold text-white transition hover:bg-white/10">See how it works</Link>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
              <span className="inline-flex items-center gap-2"><Check size={14} className="text-emerald-400" /> Your cloud account</span>
              <span className="inline-flex items-center gap-2"><Check size={14} className="text-emerald-400" /> Provider-billed</span>
              <span className="inline-flex items-center gap-2"><Check size={14} className="text-emerald-400" /> Non-signing node</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-xl sm:p-7">
            <div className="flex items-center justify-between gap-4 border-b border-slate-700 pb-5">
              <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Deployment workspace</p><h2 className="mt-1.5 text-lg font-semibold text-white">A clear path to the network</h2></div>
              <LiveIndicator compact />
            </div>
            <div className="mt-6 space-y-3">
              {[
                { number: "01", icon: Cloud, title: "Connect your provider", detail: "Authorize only the cloud account you choose", available: true },
                { number: "02", icon: Server, title: "Review server options", detail: "See the provider's current regions and plans", available: true },
                { number: "03", icon: ShieldCheck, title: "Provision and verify", detail: "Wait for canonical Beta launch readiness", available: false }
              ].map(item => {
                const Icon = item.icon;
                return <div key={item.number} className="flex items-start gap-4 rounded-xl border border-slate-700 bg-slate-800/60 p-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-700 text-slate-100"><Icon size={17} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{item.title}</p>
                      <span className={"rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider " + (item.available ? "bg-emerald-950 text-emerald-300" : "bg-amber-950 text-amber-300")}>{item.available ? "Available" : "Gated"}</span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{item.detail}</p>
                  </div>
                </div>;
              })}
            </div>
            <HomeAvailability />
            <div className="mt-5 flex items-center justify-between text-[9px] font-semibold tracking-[0.12em] text-slate-500"><span>SHARED BETA NETWORK</span><span>SAFE PROVISIONING</span></div>
          </div>
        </div>
      </section>

      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-7 sm:grid-cols-3 sm:px-6 lg:px-8">
          {[
            [Cloud, "One provider at a time", "Connect only the cloud you want to use."],
            [ClipboardCheck, "Direct provider billing", "Your cloud account remains the payer."],
            [ShieldCheck, "No signer privileges", "The guided flow is for non-signing nodes."]
          ].map(([Icon, title, detail], index) => <div key={title} className={"flex items-start gap-4 " + (index ? "sm:border-l sm:border-slate-200 sm:pl-7" : "")}>
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><Icon size={18} /></span>
            <div><p className="text-sm font-semibold text-slate-900">{title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p></div>
          </div>)}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
        <SectionHeading eyebrow="A simpler operator experience" title="Everything important, without the infrastructure maze." description="A guided entry point for new participants, with operational tools and status information kept close at hand." />
        <div className="grid gap-4 md:grid-cols-3">
          {benefits.map(item => <article key={item.number} className="rounded-2xl border border-slate-200 bg-white p-7 transition hover:border-slate-300 hover:shadow-md">
            <span className="text-xs font-bold tracking-[0.14em] text-blue-700">{item.number}</span>
            <h3 className="mt-6 text-xl font-semibold tracking-tight text-slate-950">{item.title}</h3>
            <p className="mt-3 min-h-20 text-sm leading-7 text-slate-600">{item.description}</p>
            <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:gap-3" href={item.href}>{item.action} <ArrowRight size={15} /></Link>
          </article>)}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8 lg:pb-24">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-blue-100 bg-blue-50 p-7 sm:p-10 lg:flex-row lg:items-center">
          <div className="max-w-2xl"><p className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-700">Start with your cloud account</p><h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">Get your infrastructure ready for Evechain.</h2><p className="mt-4 text-sm leading-7 text-slate-600">Inspect the providers currently supported by the portal and check deployment readiness before any server is created.</p></div>
          <Link href="/deploy" className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-bold text-white hover:bg-blue-800">Explore deployment <ArrowRight size={15} /></Link>
        </div>
      </section>
    </main>
  );
}
