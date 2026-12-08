import Link from "next/link";
import LiveIndicator from "./components/live-indicator";
import HomeAvailability from "./components/home-availability";

export default function HomePage() {
  return <main>
    <div className="page-wrap"><section className="hero">
      <div><p className="eyebrow">EVECHAIN BETA · NODE SERVICES</p>
        <h1>Your node. Your cloud account. We handle the setup.</h1>
        <p className="hero-copy">Choose a cloud provider and the server that suits you. Evechain is building a guided deployment service that prepares the Linux host and configures a non-signing Beta node on your behalf.</p>
        <div className="actions"><Link className="button-link button-primary" href="/deploy">Explore node deployment <span aria-hidden="true">→</span></Link><Link className="button-link button-secondary" href="/guide">See how it works</Link></div>
      </div>
      <aside className="hero-panel"><div className="hero-panel-head"><strong>Node deployment</strong><LiveIndicator /></div>
        <div className="step-stack">
          <div className="step-line"><span className="step-number">01</span><div><strong>Choose a cloud provider</strong><small>Use an account you control</small></div></div>
          <div className="step-line"><span className="step-number">02</span><div><strong>Review server options</strong><small>See current regions and prices</small></div></div>
          <div className="step-line"><span className="step-number">03</span><div><strong>Evechain configures the node</strong><small>Automatic setup after network launch readiness</small></div></div>
        </div><HomeAvailability />
      </aside>
    </section></div>
    <section className="trust-strip">
      <div className="trust-item"><strong>Your cloud account</strong><small>Infrastructure stays under your control</small></div>
      <div className="trust-item"><strong>Provider-billed</strong><small>Your cloud provider bills you directly</small></div>
      <div className="trust-item"><strong>Non-signing node</strong><small>Node setup never grants signer authority</small></div>
    </section>
    <div className="page-wrap">
      <section className="section"><div className="section-heading"><p className="eyebrow">A CLEARER WAY TO JOIN</p><h2>One service, with each step in its place.</h2><p>Deployment, guidance, service status and node operations live on separate pages, so visitors do not need to understand infrastructure before getting started.</p></div>
        <div className="card-grid">
          <article className="content-card"><span className="step-number">01</span><h3>Deploy</h3><p>Choose from the currently supported cloud providers and inspect live server options for your account.</p><Link href="/deploy">Open deployment →</Link></article>
          <article className="content-card"><span className="step-number">02</span><h3>Understand the process</h3><p>Learn what a cloud server is, how billing works and what Evechain configures for you.</p><Link href="/guide">Read the guide →</Link></article>
          <article className="content-card"><span className="step-number">03</span><h3>Manage your node</h3><p>Existing operators can access the Node Agent console for node health, operations and network identity.</p><Link href="/console.html">Open operator console →</Link></article>
        </div>
      </section>
      <section className="section"><div className="split-panel">
        <div><p className="eyebrow">WHO DOES WHAT</p><h2>Your provider runs the server. Evechain prepares the node.</h2></div>
        <div><p>You choose the provider, authorize your own account and approve its infrastructure charges. Evechain’s deployment controller is designed to install the required software and verified Beta network configuration without asking newcomers to configure Linux themselves.</p><div className="callout">We will not create a billable VM until the shared Beta network identity, approved peers and pinned software releases are verifiable. A provider account check is not the same as a working node.</div></div>
      </div></section>
    </div>
  </main>;
}
