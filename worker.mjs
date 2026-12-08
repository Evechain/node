import { inspectProvider, listProviders } from './lib/cloud-providers.mjs';

function listWorkspaceProviders() {
  return listProviders().map(provider => ({ ...provider, accountInspection: true, serverProvisioning: false }));
}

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

async function readJson(request, maxBytes = 16384) {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new Error('Request body is too large.');
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error('Request body must be valid JSON.'); }
}

function betaBootstrapReady(env) {
  return Boolean(
    env.EVECHAIN_BETA_NETWORK_ID &&
    env.EVECHAIN_BETA_GENESIS_URL &&
    /^[a-f0-9]{64}$/i.test(env.EVECHAIN_BETA_GENESIS_COMMITMENT || '') &&
    /^[a-f0-9]{40}$/i.test(env.EVECHAIN_CORE_COMMIT || '') &&
    /^[a-f0-9]{40}$/i.test(env.EVECHAIN_NODE_AGENT_COMMIT || '') &&
    env.EVECHAIN_BETA_BOOTSTRAP_PEERS
  );
}

async function rateLimit(request, env, scope, maximum = 12) {
  if (!env.DB) throw new Error('Deployment database binding is missing.');
  const address = request.headers.get('CF-Connecting-IP') || 'unknown';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope + ':' + address));
  const key = [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  const row = await env.DB.prepare('SELECT window_started_at, request_count FROM deployment_rate_limits WHERE key_hash = ?').bind(key).first();
  if (!row || now - row.window_started_at >= 60000) {
    await env.DB.prepare('INSERT INTO deployment_rate_limits (key_hash, window_started_at, request_count) VALUES (?, ?, 1) ON CONFLICT(key_hash) DO UPDATE SET window_started_at=excluded.window_started_at, request_count=1').bind(key, now).run();
    return;
  }
  if (row.request_count >= maximum) throw new Error('Too many requests. Wait one minute and try again.');
  await env.DB.prepare('UPDATE deployment_rate_limits SET request_count = request_count + 1 WHERE key_hash = ?').bind(key).run();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/deployment/capabilities' && request.method === 'GET') {
      const databaseReady = Boolean(env.DB);
      const betaReady = betaBootstrapReady(env);
      return jsonResponse(200, {
        mode: 'cloud-provisioning',
        ready: false,
        provisioningEnabled: false,
        databaseReady,
        betaBootstrapReady: betaReady,
        providers: listWorkspaceProviders(),
        code: !databaseReady ? 'DEPLOYMENT_DATABASE_NOT_CONFIGURED' :
          !betaReady ? 'BETA_BOOTSTRAP_NOT_CONFIGURED' : 'VM_PROVISIONING_NOT_ACCEPTED',
        reason: !databaseReady ? 'The deployment database is not connected.' :
          !betaReady ? 'Cloud accounts can be checked, but VM creation is locked until the exact canonical Beta genesis, commitment, network ID, approved peers and pinned Core and Node Agent commits are configured.' :
          'The Beta trust package is configured, but VM creation and automatic node bootstrap have not passed end-to-end acceptance.'
      });
    }

    if (url.pathname === '/api/providers' && request.method === 'GET') {
      return jsonResponse(200, { providers: listWorkspaceProviders() });
    }

    const providerMatch = url.pathname.match(/^\/api\/providers\/([a-z-]+)\/inspect$/);
    if (providerMatch && request.method === 'POST') {
      try {
        await rateLimit(request, env, 'provider-inspect', 8);
        const body = await readJson(request);
        const result = await inspectProvider(providerMatch[1], body.token);
        return jsonResponse(200, result);
      } catch (error) {
        const status = /Too many requests/.test(error.message) ? 429 :
          /not supported/.test(error.message) ? 400 : 422;
        return jsonResponse(status, { error: error.message || 'Could not verify the cloud account.' });
      }
    }

    if (url.pathname === '/api/deployments' && request.method === 'POST') {
      try {
        await rateLimit(request, env, 'create-deployment', 3);
        if (!betaBootstrapReady(env)) {
          return jsonResponse(503, {
            error: 'No server was created. The canonical Beta bootstrap package is not configured and verified yet.',
            code: 'BETA_BOOTSTRAP_NOT_CONFIGURED'
          });
        }
        return jsonResponse(501, {
          error: 'The provider-specific VM creation and bootstrap release gate is not enabled for this deployment environment.',
          code: 'PROVIDER_PROVISIONING_NOT_ENABLED'
        });
      } catch (error) {
        return jsonResponse(/Too many requests/.test(error.message) ? 429 : 503, {
          error: error.message || 'The deployment request could not be processed.'
        });
      }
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
