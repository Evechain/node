export function siteHeader(active = "home") {
  const links = [
    ["home", "/", "Home"],
    ["deploy", "/deploy.html", "Deploy a node"],
    ["guide", "/guide.html", "How it works"],
    ["status", "/status.html", "Service status"]
  ];
  return `
    <a class="skip-link" href="#main-content">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <a class="site-brand" href="/" aria-label="Evechain home">
          <img src="/evechain-mark.svg" alt="" width="34" height="34">
          <span><strong>EVECHAIN</strong><small>NODE SERVICES</small></span>
        </a>
        <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-navigation">
          <span class="sr-only">Toggle navigation</span><i></i><i></i>
        </button>
        <nav id="site-navigation" class="site-navigation" aria-label="Main navigation">
          ${links.map(([key, href, label]) => `<a href="${href}" ${active === key ? 'aria-current="page"' : ''}>${label}</a>`).join("")}
          <a class="nav-console" href="/console.html">Operator console <span aria-hidden="true">↗</span></a>
        </nav>
      </div>
    </header>`;
}
