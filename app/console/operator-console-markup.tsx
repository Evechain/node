import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

export default function OperatorConsoleMarkup(){
 const [portalReady, setPortalReady] = useState(false);
 useLayoutEffect(() => setPortalReady(true), []);
 return <>
 <div className="legacy-console-root">
  <main id="login-screen" className="login-shell">
    <section className="login-aside" aria-label="Evechain network">
      <a className="login-brand" href="/" aria-label="Evechain home">
        <img className="brand-mark" src="/evechain-mark.svg" alt="" />
        <span><strong>EVECHAIN</strong><small>BETA NETWORK</small></span>
      </a>
      <div className="login-aside-copy">
        <p className="eyebrow">JOIN THE EVECHAIN NETWORK</p>
        <h1>Your node, deployed for you.</h1>
        <p>Choose a cloud provider you trust. Evechain handles the server setup, software installation and network configuration. Your infrastructure bill stays with your provider.</p>
      </div>
      <div className="login-aside-foot">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 16 5v4.8c0 3.5-2.4 6.2-6 7.7-3.6-1.5-6-4.2-6-7.7V5l6-2.5Z"/><path d="m7.5 9.8 1.7 1.7 3.5-3.7"/></svg>
        <span>Your cloud account. Your node. Your keys.</span>
      </div>
    </section>

    <section className="login-main">
      <div className="login-card">
        <section id="deploy-panel" className="deploy-panel" aria-labelledby="deploy-title">
          <div className="start-brand">
            <img src="/evechain-mark.svg" alt="" />
            <div><strong>Evechain</strong><small>NODE DEPLOYMENT</small></div>
          </div>
          <p className="eyebrow">BETA FULL NODE</p>
          <h2 id="deploy-title">Deploy your node</h2>
          <p className="muted deploy-intro">No server to set up yourself. Pick a cloud provider, connect your account and choose the server. Evechain will configure the node on that server for you.</p>

          <div className="deploy-flow" aria-label="Deployment process">
            <div className="deploy-flow-step"><span>1</span><div><strong>Choose a provider</strong><small>Use your own cloud account</small></div></div>
            <span className="deploy-flow-line" aria-hidden="true"></span>
            <div className="deploy-flow-step"><span>2</span><div><strong>Choose a server</strong><small>Region and machine size</small></div></div>
            <span className="deploy-flow-line" aria-hidden="true"></span>
            <div className="deploy-flow-step"><span>3</span><div><strong>Evechain sets it up</strong><small>Install, verify and start the node</small></div></div>
          </div>

          <div className="provider-section-heading">
            <div><h3>Cloud providers</h3><p className="muted">Use an account you already have, or create one with a provider.</p></div>
            <span className="pill neutral">PROVIDER-BILLED</span>
          </div>

          <div id="provider-grid" className="provider-grid">
            <button type="button" className="provider-option" data-provider="aws" disabled><span className="provider-monogram aws">a</span><span><strong>Amazon Web Services</strong><small>AWS EC2</small></span><span className="provider-status">Coming soon</span></button>
            <button type="button" className="provider-option" data-provider="azure" disabled><span className="provider-monogram azure">A</span><span><strong>Microsoft Azure</strong><small>Azure Virtual Machines</small></span><span className="provider-status">Coming soon</span></button>
            <button type="button" className="provider-option" data-provider="google-cloud" disabled><span className="provider-monogram google">G</span><span><strong>Google Cloud</strong><small>Compute Engine</small></span><span className="provider-status">Coming soon</span></button>
            <button type="button" className="provider-option" data-provider="oracle-cloud" disabled><span className="provider-monogram oracle">O</span><span><strong>Oracle Cloud</strong><small>Compute Instances</small></span><span className="provider-status">Coming soon</span></button>
            <button type="button" className="provider-option" data-provider="digitalocean"><span className="provider-monogram digitalocean">D</span><span><strong>DigitalOcean</strong><small>Droplets</small></span><span className="provider-status">Connect account</span></button>
            <button type="button" className="provider-option" data-provider="hetzner"><span className="provider-monogram hetzner">H</span><span><strong>Hetzner Cloud</strong><small>Cloud Servers</small></span><span className="provider-status">Connect account</span></button>
            <button type="button" className="provider-option" data-provider="vultr"><span className="provider-monogram vultr">V</span><span><strong>Vultr</strong><small>Cloud Compute</small></span><span className="provider-status">Connect account</span></button>
          </div>          <section id="provider-connect-panel" className="provider-connect-panel hidden" aria-labelledby="provider-connect-title">
            <button id="provider-connect-back" className="button quiet back-link" type="button">Back to providers</button>
            <h3 id="provider-connect-title">Connect your cloud account</h3>
            <p id="provider-connect-description" className="muted small">Your token is sent securely to Evechain to check your account and available server options. It is not saved.</p>
            <form id="provider-inspect-form" className="stack">
              <div className="field"><label htmlFor="provider-api-token">Cloud API token</label><input id="provider-api-token" type="password" autoComplete="off" required minLength={12} /><small>Create a scoped API token in your provider dashboard. Never use your account password.</small></div>
              <button id="provider-inspect-submit" className="button primary full" type="submit">Verify account and load server options</button>
            </form>
            <div id="provider-inspect-result" className="result-box hidden" role="status"></div>
            <p id="provider-inspect-error" className="form-error" role="alert"></p>
          </section>

          <div id="deployment-status" className="deployment-status" role="status" aria-live="polite">
            <span className="deployment-status-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.2"/><path d="M10 8.5v4M10 6h.1"/></svg></span>
            <div><strong id="deployment-status-title">Checking deployment availability</strong><p id="deployment-status-message">Checking which cloud providers can be connected from this deployment service.</p></div>
          </div>

          <div className="billing-note">
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.8" y="4.5" width="14.4" height={11} rx="1.8"/><path d="M2.8 8h14.4M6 12h3"/></svg>
            <p><strong>You pay the cloud provider directly.</strong> Your provider charges your account for the VM, storage, public IP and network usage. Evechain does not resell the server.</p>
          </div>

          <button id="manage-existing-node" className="button quiet full" type="button">Already have an Evechain node? Open operator access</button>
          <p className="deploy-footnote">Your provider credentials will only be requested when a working integration is available. Do not send cloud passwords or API keys by email or chat.</p>
        </section>

        <section id="connect-panel" className="connect-panel hidden" aria-labelledby="connect-title">
          <button id="connect-back-to-welcome" className="button quiet back-link" type="button">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 4.5-5.5 5.5 5.5 5.5M7.5 10h10"/></svg>
            Back to deployment
          </button>
          <p className="eyebrow">OPERATOR ACCESS</p>
          <h2 id="connect-title">Connect to an existing node</h2>
          <p className="muted connect-intro">Use this only to manage a node that has already been deployed and has an Evechain Node Agent installed.</p>
          <div id="backend-message" className="result-box hidden" role="status"></div>
          <form id="backend-connect-form" className="stack">
            <div className="field">
              <label htmlFor="backend-url">Node Agent address</label>
              <input id="backend-url" type="url" inputMode="url" placeholder="https://your-node-address" autoComplete="url" required />
            </div>
            <button className="button primary full" type="submit">Connect</button>
            <p id="backend-connect-error" className="form-error" role="alert"></p>
          </form>
        </section>

        <form id="setup-form" className="stack hidden">
          <div className="form-heading">
            <p className="eyebrow">FIRST-TIME SETUP</p>
            <h3>Create your administrator account</h3>
            <p className="muted small">Enter the one-time setup code for this Node Agent, then choose a password.</p>
          </div>
          <div className="field"><label htmlFor="setup-token">One-time setup code</label><input id="setup-token" type="password" autoComplete="one-time-code" required /></div>
          <div className="field"><label htmlFor="setup-password">Create a password</label><input id="setup-password" type="password" autoComplete="new-password" minLength={20} required /><small>Use at least 20 characters.</small></div>
          <div className="field"><label htmlFor="setup-password-confirm">Confirm password</label><input id="setup-password-confirm" type="password" autoComplete="new-password" minLength={20} required /></div>
          <button className="button primary full" type="submit">Create administrator</button>
          <p id="setup-error" className="form-error" role="alert"></p>
        </form>

        <form id="login-form" className="stack hidden">
          <div className="form-heading"><p className="eyebrow">NODE ADMINISTRATOR</p><h3>Welcome back</h3><p className="muted small">Sign in to manage your deployed node.</p></div>
          <div className="field"><label htmlFor="login-password">Administrator password</label><input id="login-password" type="password" autoComplete="current-password" required /></div>
          <button className="button primary full" type="submit">Sign in</button>
          <p id="login-error" className="form-error" role="alert"></p>
        </form>

        <button id="show-recovery" className="button text-button full hidden" type="button">Forgot administrator password?</button>
        <form id="recovery-form" className="stack hidden">
          <div className="form-heading"><p className="eyebrow">ACCOUNT RECOVERY</p><h3>Reset your password</h3><p className="muted small">Enter the one-time recovery code issued for this Node Agent.</p></div>
          <div className="field"><label htmlFor="recovery-token">Recovery code</label><input id="recovery-token" type="password" autoComplete="one-time-code" required /></div>
          <div className="field"><label htmlFor="recovery-password">New password</label><input id="recovery-password" type="password" autoComplete="new-password" minLength={20} required /></div>
          <div className="field"><label htmlFor="recovery-password-confirm">Confirm new password</label><input id="recovery-password-confirm" type="password" autoComplete="new-password" minLength={20} required /></div>
          <button className="button primary full" type="submit">Reset password</button>
          <button className="button text-button full" id="back-to-login" type="button">Back to sign in</button>
          <p id="recovery-error" className="form-error" role="alert"></p>
        </form>

        <button id="change-server" className="button quiet full hidden" type="button">Change node address</button>
        <div className="login-security-note">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 16 5v4.8c0 3.5-2.4 6.2-6 7.7-3.6-1.5-6-4.2-6-7.7V5l6-2.5Z"/><path d="m7.5 9.8 1.7 1.7 3.5-3.7"/></svg>
          <p>Only connect to a node you operate or trust. Your administrator password is sent directly to its Node Agent over HTTPS.</p>
        </div>
      </div>
      <p className="login-copyright">EVECHAIN NODE DEPLOYMENT <span>·</span> BETA</p>
    </section>
  </main>

  <div id="app-shell" className="app-shell hidden">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="Evechain Node Console home">
        <img className="brand-mark small" src="/evechain-mark.svg" alt="" />
        <span className="brand-copy"><strong>EVECHAIN</strong><small>NODE CONSOLE</small></span>
      </a>

      <div className="side-label">WORKSPACE</div>
      <nav className="nav" aria-label="Main navigation">
        <button className="nav-item active" type="button" data-view="overview">
          <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><rect x="2.5" y="2.5" width={6} height={6} rx="1"/><rect x="11.5" y="2.5" width={6} height={6} rx="1"/><rect x="2.5" y="11.5" width={6} height={6} rx="1"/><rect x="11.5" y="11.5" width={6} height={6} rx="1"/></svg></span>
          <span>Overview</span>
        </button>
        <button className="nav-item" type="button" data-view="create">
          <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 3.2v13.6M3.2 10h13.6"/></svg></span>
          <span>Create node</span>
        </button>
        <button className="nav-item" type="button" data-view="operations">
          <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M5 5.5h10M5 10h10M5 14.5h6"/><circle cx="3" cy="5.5" r=".7"/><circle cx="3" cy="10" r=".7"/><circle cx="3" cy="14.5" r=".7"/></svg></span>
          <span>Operations</span>
        </button>
        <button className="nav-item" type="button" data-view="network">
          <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.2"/><circle cx="10" cy="10" r="3"/><path d="M10 2.8v4.1M17.2 10h-4.1M10 17.2v-4.1M2.8 10h4.1"/></svg></span>
          <span>Network identity</span>
        </button>
      </nav>

      <div className="sidebar-spacer"></div>
      <div className="sidebar-agent">
        <span className="agent-indicator"></span>
        <div><strong>Node Agent</strong><small>Operator managed</small></div>
      </div>
      <div className="sidebar-bottom">
        <p>Private keys remain on the operator host. Signer mode is disabled.</p>
        <button id="logout-button" className="logout-button" type="button">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3.5H4.5v13H8M11.5 6.5 15 10l-3.5 3.5M6.5 10H15"/></svg>
          <span>Sign out</span>
        </button>
      </div>
    </aside>

    <section className="main-area">
      <header className="topbar">
        <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-separator">/</span><strong id="breadcrumb-current">Overview</strong></div>
        <div className="topbar-right">
          <span className="profile-pill"><span className="beta-dot"></span> BETA NETWORK</span>
          <span className="topbar-divider"></span>
          <span className="topbar-context">Operator console</span>
        </div>
      </header>

      <div className="content-wrap">
        <section id="view-overview" className="view active-view">
          <div className="page-heading">
            <div>
              <p className="eyebrow">WORKSPACE / BETA</p>
              <h1>Node overview</h1>
              <p className="muted">Monitor your node, verify network readiness and manage your operator deployment.</p>
            </div>
            <button className="button primary" type="button" data-go="create">Create node</button>
          </div>

          <div id="setup-banner" className="banner">
            <div className="banner-icon" aria-hidden="true">
              <svg viewBox="0 0 20 20"><path d="M10 2.5v8M10 14.5v.2"/><circle cx="10" cy="10" r="7.3"/></svg>
            </div>
            <div className="banner-copy">
              <strong>Connect the Node Agent to Evechain Core</strong>
              <p>Configure the Core source checkout and a compatible, verified evechain-node binary on this operator host.</p>
            </div>
            <span id="core-status" className="pill warning">Checking</span>
          </div>

          <div className="section-row">
            <div><h2>Node status</h2><p className="muted">Latest information reported by your Node Agent.</p></div>
            <button id="refresh-button" className="button secondary button-small" type="button">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.2 8A6.4 6.4 0 0 0 5.1 5.2L3.5 7M3.5 7V3.8M3.5 7h3.2M3.8 12A6.4 6.4 0 0 0 14.9 14.8l1.6-1.8M16.5 13v3.2M16.5 13h-3.2"/></svg>
              Refresh
            </button>
          </div>

          <div id="empty-state" className="empty-state panel">
            <div className="empty-illustration" aria-hidden="true">
              <svg viewBox="0 0 48 48"><rect x="7" y="8" width={34} height={13} rx="2.5"/><rect x="7" y="27" width={34} height={13} rx="2.5"/><path d="M13 14.5h.1M18 14.5h.1M13 33.5h.1M18 33.5h.1M25 14.5h10M25 33.5h10"/></svg>
            </div>
            <p className="eyebrow">NODE NOT PROVISIONED</p>
            <h2>No node has been created</h2>
            <p className="muted max-copy">Create a non-signing Beta Full Node using the canonical shared genesis and the bootstrap peers approved by the network operators.</p>
            <button className="button primary" type="button" data-go="create">Start node setup</button>
            <div className="empty-foot"><span className="status-dot green"></span> No network changes have been made</div>
          </div>

          <div id="node-overview" className="hidden">
            <div className="metric-grid">
              <article className="metric-card panel"><div className="metric-label">NODE STATUS</div><div id="metric-status" className="metric-value">—</div><div id="metric-status-caption" className="metric-foot">Waiting for runtime</div></article>
              <article className="metric-card panel"><div className="metric-label">LEDGER HEIGHT</div><div id="metric-height" className="metric-value">—</div><div className="metric-foot">Observed by this node</div></article>
              <article className="metric-card panel"><div className="metric-label">CONNECTED PEERS</div><div id="metric-peers" className="metric-value">—</div><div className="metric-foot">P2P connections</div></article>
              <article className="metric-card panel"><div className="metric-label">CONSENSUS ROLE</div><div className="metric-value">Full node</div><div className="metric-foot"><span className="status-dot green"></span> Non-signing</div></article>
            </div>

            <div className="overview-grid">
              <article className="panel info-panel">
                <div className="panel-heading"><div><h3>Node identity</h3><p className="muted">Public identity generated on this operator host.</p></div><span className="pill neutral">LOCAL KEY CUSTODY</span></div>
                <dl className="detail-list">
                  <div><dt>Node name</dt><dd id="detail-name">—</dd></div>
                  <div><dt>Node ID</dt><dd className="mono" id="detail-node-id">—</dd></div>
                  <div><dt>Peer ID</dt><dd className="mono" id="detail-peer-id">—</dd></div>
                  <div><dt>Operator</dt><dd id="detail-operator">—</dd></div>
                </dl>
              </article>
              <article className="panel info-panel">
                <div className="panel-heading"><div><h3>Network connection</h3><p className="muted">Canonical network verification.</p></div><span id="network-verified" className="pill warning">PENDING</span></div>
                <dl className="detail-list">
                  <div><dt>Network</dt><dd id="detail-network">—</dd></div>
                  <div><dt>Profile</dt><dd>BETA</dd></div>
                  <div><dt>Protocol</dt><dd id="detail-protocol">—</dd></div>
                  <div><dt>Genesis commitment</dt><dd id="detail-genesis" className="mono">—</dd></div>
                  <div><dt>Latest state root</dt><dd id="detail-state-root" className="mono">—</dd></div>
                </dl>
              </article>
            </div>
            <div className="panel state-panel">
              <div className="panel-heading"><div><h3>Runtime health</h3><p className="muted">Runtime readiness is separate from network finality.</p></div><span id="health-pill" className="pill warning">CHECKING</span></div>
              <div className="health-track"><span id="health-fill"></span></div>
              <div className="health-notes"><span id="health-message">Awaiting node response.</span><span id="health-updated">—</span></div>
            </div>
          </div>
        </section>

        <section id="view-create" className="view">
          <div className="page-heading compact">
            <div><p className="eyebrow">NODE PROVISIONING / BETA</p><h1>Create a node</h1><p className="muted">Configure a non-signing Full Node on infrastructure you operate.</p></div>
            <span className="role-tag"><span className="status-dot green"></span> FULL NODE · NON-SIGNING</span>
          </div>

          <div className="wizard-layout">
            <div className="wizard-main">
              <form id="create-form" className="panel form-panel">
                <div className="form-section">
                  <div className="form-step"><span>01</span><div><h3>Operator and endpoint</h3><p className="muted">Identify this host and its public network addresses.</p></div></div>
                  <div className="form-grid">
                    <div className="field"><label htmlFor="operator-id">Operator ID <b>*</b></label><input id="operator-id" name="operatorId" placeholder="operator-yourname" minLength={3} maxLength={64} required /><small>Use a unique, permanent operator identifier.</small></div>
                    <div className="field"><label htmlFor="node-name">Node display name <b>*</b></label><input id="node-name" name="nodeName" value="Evechain Beta RPC" maxLength={80} required /></div>
                    <div className="field"><label htmlFor="public-host">Public P2P hostname <b>*</b></label><input id="public-host" name="publicHost" value="p2p.node.evechain.org" required /><small>DNS must resolve to this server.</small></div>
                    <div className="field"><label htmlFor="public-api">Public HTTPS RPC URL <b>*</b></label><input id="public-api" name="publicApiUrl" type="url" value="https://rpc.node.evechain.org" required /><small>Configure a TLS proxy to the local API port.</small></div>
                    <div className="field"><label htmlFor="p2p-port">Public P2P TCP port</label><input id="p2p-port" name="p2pPort" type="number" min={1024} max={65535} value="9000" required /></div>
                    <div className="field"><label htmlFor="api-port">Local API port</label><input id="api-port" name="apiPort" type="number" min={1024} max={65535} value="8080" required /><small>Bound to 127.0.0.1 only.</small></div>
                  </div>
                </div>

                <div className="form-divider"></div>

                <div className="form-section">
                  <div className="form-step"><span>02</span><div><h3>Canonical Beta network</h3><p className="muted">Network identity is pinned by the server and verified with Evechain Core.</p></div></div>
                  <div id="beta-network-card" className="secure-note">
                    <span className="secure-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.2"/><circle cx="10" cy="10" r="2.8"/><path d="M10 2.8v4.4M17.2 10h-4.4M10 17.2v-4.4M2.8 10h4.4"/></svg></span>
                    <div>
                      <strong id="beta-network-title">Checking the canonical Beta network…</strong>
                      <p id="beta-network-description">The shared genesis commitment and approved bootstrap peers are loaded from the operator backend. Node operators do not upload or choose network identity files.</p>
                    </div>
                  </div>
                </div>

                <div className="form-divider"></div>

                <div className="form-section">
                  <div className="form-step"><span>03</span><div><h3>Protect the node identity</h3><p className="muted">The encrypted node key and passphrase remain on this server.</p></div></div>
                  <div className="form-grid">
                    <div className="field"><label htmlFor="node-passphrase">Key passphrase <b>*</b></label><input id="node-passphrase" type="password" autoComplete="new-password" minLength={20} placeholder="At least 20 characters" required /><small>Use a strong, unique passphrase and back it up securely.</small></div>
                    <div className="field"><label htmlFor="node-passphrase-confirm">Confirm passphrase <b>*</b></label><input id="node-passphrase-confirm" type="password" autoComplete="new-password" minLength={20} required /></div>
                  </div>
                  <div className="secure-note"><span className="secure-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><rect x="4" y="8.5" width={12} height={9} rx="1.5"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5M10 12v2"/></svg></span><div><strong>Private keys remain on the operator host</strong><p>The controller writes the encrypted identity and passphrase file with owner-only permissions. The dashboard does not provide a private-key export endpoint.</p></div></div>
                </div>

                <div className="form-actions">
                  <button type="button" id="preflight-button" className="button secondary">Validate configuration</button>
                  <button type="submit" id="create-button" className="button primary" disabled>Create and start node</button>
                </div>
                <div id="preflight-result" className="result-box hidden" aria-live="polite"></div>
                <p id="create-error" className="form-error" role="alert"></p>
              </form>
            </div>

            <aside className="wizard-aside">
              <div className="panel aside-card">
                <p className="eyebrow">PROVISIONING STEPS</p>
                <div className="flow-list">
                  <div className="flow-item done"><span>1</span><div><strong>Verify shared genesis</strong><small>Core validates network identity.</small></div></div>
                  <div className="flow-item"><span>2</span><div><strong>Generate node identity</strong><small>Encrypted key, no signer key.</small></div></div>
                  <div className="flow-item"><span>3</span><div><strong>Start node runtime</strong><small>Persistent local ledger.</small></div></div>
                  <div className="flow-item"><span>4</span><div><strong>Register provider</strong><small>Quorum-signed manifest approval.</small></div></div>
                </div>
              </div>
              <div className="panel warning-card">
                <div className="warning-title"><span>!</span> Network safeguards</div>
                <p>This console provisions Beta Full Nodes only. It does not create a new public genesis or change signer membership.</p>
                <ul><li>Two real bootstrap peers are required.</li><li>Signer mode is always disabled.</li><li>HTTPS and public P2P reachability must be configured.</li><li>Provider approval requires a signed manifest.</li></ul>
              </div>
            </aside>
          </div>
        </section>

        <section id="view-operations" className="view">
          <div className="page-heading compact">
            <div><p className="eyebrow">RUNTIME CONTROL</p><h1>Operations</h1><p className="muted">Control the node process managed by your Node Agent.</p></div>
            <span id="ops-status" className="pill neutral">NO NODE</span>
          </div>
          <div id="operations-empty" className="panel empty-small"><h3>No node is provisioned</h3><p className="muted">Create a Beta Full Node before using runtime controls.</p><button className="button primary" type="button" data-go="create">Create node</button></div>
          <div id="operations-content" className="hidden">
            <div className="panel action-panel">
              <div><p className="eyebrow">PROCESS CONTROL</p><h2 id="ops-node-name">Evechain node</h2><p className="muted" id="ops-node-id">—</p></div>
              <div className="action-buttons"><button id="start-button" className="button secondary" type="button">Start</button><button id="restart-button" className="button secondary" type="button">Restart</button><button id="stop-button" className="button danger" type="button">Stop</button></div>
            </div>
            <div className="panel log-panel"><div className="panel-heading"><div><h3>Runtime logs</h3><p className="muted">Recent output from evechain-node.</p></div><button id="logs-refresh" className="button secondary button-small" type="button">Reload logs</button></div><pre id="node-logs" className="log-output">No logs available.</pre></div>
            <div className="panel manifest-panel">
              <div className="panel-heading"><div><h3>Register RPC provider</h3><p className="muted">Install a manifest only after the signer quorum has approved your exact node identity.</p></div><span id="manifest-status" className="pill warning">NOT REGISTERED</span></div>
              <div className="field"><label htmlFor="manifest-file">Quorum-signed NetworkManifest v2</label><input id="manifest-file" type="file" accept=".json,application/json" /></div>
              <p className="muted small">Core verifies the signatures against the canonical genesis. The manifest must list this exact HTTPS URL, operator ID, node ID and Peer ID.</p>
              <button id="manifest-button" className="button secondary" type="button">Verify and install manifest</button>
              <p id="manifest-result" className="form-error"></p>
            </div>
          </div>
        </section>

        <section id="view-network" className="view">
          <div className="page-heading compact"><div><p className="eyebrow">TRUST AND IDENTITY</p><h1>Network identity</h1><p className="muted">Inspect verified network parameters and your public node record.</p></div></div>
          <div id="network-empty" className="panel empty-small"><h3>No node identity yet</h3><p className="muted">Your public node identity will appear after provisioning.</p></div>
          <div id="network-content" className="hidden">
            <div className="panel info-panel">
              <div className="panel-heading"><div><h3>Canonical Beta identity</h3><p className="muted">Values read from the verified genesis and local runtime configuration.</p></div><span className="profile-pill">BETA</span></div>
              <dl className="detail-list large-details">
                <div><dt>Network ID</dt><dd id="network-id">—</dd></div>
                <div><dt>Genesis commitment</dt><dd className="mono" id="network-commitment">—</dd></div>
                <div><dt>Latest state root</dt><dd className="mono" id="network-state-root">—</dd></div>
                <div><dt>Signer-set hash</dt><dd className="mono" id="network-signer-hash">—</dd></div>
                <div><dt>Protocol version</dt><dd id="network-protocol">—</dd></div>
                <div><dt>Quorum threshold</dt><dd id="network-quorum">—</dd></div>
                <div><dt>Initial active signers</dt><dd id="network-signers">—</dd></div>
              </dl>
            </div>
            <div className="panel info-panel">
              <div className="panel-heading"><div><h3>Public provider record</h3><p className="muted">This record is safe to share with the network coordinator.</p></div><button id="copy-provider" className="button secondary button-small" type="button">Copy public record</button></div>
              <pre id="provider-json" className="json-output"></pre>
            </div>
            <div className="secure-note">
              <span className="secure-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><rect x="4" y="8.5" width={12} height={9} rx="1.5"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5"/></svg></span>
              <div><strong>Key custody boundary</strong><p>Only the encrypted node key and passphrase file exist in the private identity directory. The public provider record contains no signing secret and does not grant consensus authority.</p></div>
            </div>
          </div>
        </section>

        <footer className="footer"><span>EVECHAIN NODE CONSOLE <span className="footer-dot">·</span> OPERATOR BUILD</span><span>Self-hosted control plane <span className="footer-dot">·</span> Keys remain local</span></footer>
      </div>
    </section>
  </div>

  </div>
  {portalReady ? createPortal(
    <div id="toast" className="toast" aria-hidden="true">
      <section className="toast-panel" role="dialog" aria-modal="true" aria-labelledby="toast-heading" aria-describedby="toast-message">
        <header className="toast-header">
          <span className="toast-brand" aria-label="Eve bot">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M11 9.5h10a5 5 0 0 1 5 5v7a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4v-7a5 5 0 0 1 5-5Z"/>
              <path d="M16 4.5v5M13 4.5h6M6 16H3.5M28.5 16H26M12 17h.1M20 17h.1M12 21h8"/>
              <circle cx="12" cy="17" r="1.5"/><circle cx="20" cy="17" r="1.5"/>
            </svg>
          </span>
          <div className="toast-heading-copy">
            <strong id="toast-label" className="toast-label">EVE INTELLIGENCE</strong>
            <h2 id="toast-heading" className="toast-heading">I'm working on this for you.</h2>
            <p id="toast-state" className="toast-state">PROCESS RUNNING</p>
          </div>
          <div className="toast-actions">
            <button id="toast-copy" className="toast-action toast-copy hidden" type="button" aria-label="Copy error details" title="Copy error details">
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="6" width="9" height="11" rx="1.5"/><path d="M13 6V4.8A1.8 1.8 0 0 0 11.2 3H5.8A1.8 1.8 0 0 0 4 4.8v8.4A1.8 1.8 0 0 0 5.8 15H7"/></svg>
            </button>
            <button id="toast-close" className="toast-action toast-close" type="button" aria-label="Close Eve message" title="Close">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>
            </button>
          </div>
        </header>
        <main className="toast-content">
          <span id="toast-icon" className="toast-icon" aria-hidden="true"></span>
          <p id="toast-message" className="toast-message"></p>
          <div className="toast-progress-track"><span className="toast-progress-fill"></span></div>
        </main>
        <footer className="toast-footer"><span className="toast-footer-mark">E</span><span>EVE INTELLIGENCE</span><span className="toast-footer-note">Eve is here to help.</span></footer>
      </section>
    </div>,
    document.body
  ) : null}
 </>;
}
