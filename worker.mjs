function jsonResponse(status, payload) {
  return Response.json(payload, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // The portal's future control plane lives in this Worker. Do not request
    // provider credentials from a browser until a real adapter is enabled.
    if (url.pathname === '/api/deployment/capabilities' && request.method === 'GET') {
      return jsonResponse(200, {
        mode: 'cloud-provisioning',
        ready: false,
        providers: [],
        plannedProviders: [
          'aws',
          'azure',
          'google-cloud',
          'oracle-cloud',
          'digitalocean',
          'hetzner',
          'vultr'
        ],
        code: 'CLOUD_PROVISIONING_NOT_CONFIGURED',
        reason: 'Cloud deployment is not enabled yet. Provider adapters, verified Beta bootstrap artifacts and deployment lifecycle handling must be configured before this service can create billable cloud resources.'
      });
    }

    if (url.pathname === '/api/deployments' && request.method === 'POST') {
      return jsonResponse(503, {
        error: 'Cloud deployment is not enabled in this environment. No cloud credentials were used and no server was created.',
        code: 'CLOUD_PROVISIONING_NOT_CONFIGURED'
      });
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return jsonResponse(404, {
        error: 'This API route is not available.',
        code: 'API_ROUTE_NOT_FOUND'
      });
    }

    return env.ASSETS.fetch(request);
  }
};
