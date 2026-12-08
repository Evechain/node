export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // The Cloudflare Worker hosts only the static operator portal.
    // Node control APIs must be reached through an operator-selected Node Agent.
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return Response.json({
        error: 'This address hosts the Evechain portal, not a node backend. Connect your operator-owned Node Agent URL to manage a node.',
        code: 'NODE_AGENT_REQUIRED',
        agentRequired: true
      }, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer'
        }
      });
    }

    return env.ASSETS.fetch(request);
  }
};
