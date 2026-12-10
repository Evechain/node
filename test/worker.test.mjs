import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';

function request(path, method = 'GET') {
  return new Request('https://portal.evechain.example' + path, { method });
}

test('deployment capabilities clearly report that cloud provisioning is not enabled', async () => {
  const response = await worker.fetch(request('/api/deployment/capabilities'), {
    DB: {}, ASSETS: { fetch: async () => new Response('static asset') }
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.mode, 'cloud-provisioning');
  assert.equal(body.ready, false);
  assert.equal(body.databaseReady, true);
  assert.equal(body.betaBootstrapReady, false);
  assert.equal(body.code, 'BETA_TRUST_PACKAGE_NOT_CONFIGURED');
  assert.deepEqual(body.providers.map(provider => provider.id), [
    'digitalocean', 'hetzner', 'vultr', 'linode', 'upcloud', 'scaleway', 'daytona',
    'gcore', 'cherry', 'leaseweb', 'hostinger', 'kamatera', 'contabo',
    'exoscale', 'atlantic', 'ovhcloud', 'ionos', 'aws', 'google-cloud', 'oracle', 'azure', 'github-codespaces', 'kaggle'
  ]);
  assert.ok(body.providers.every(provider => provider.enabled === true));
  assert.ok(body.providers.every(provider => provider.accountInspection === true));
  assert.ok(body.providers.every(provider => provider.serverProvisioning === false),
    "No provider may be advertised as deployable before create/bootstrap acceptance passes");
});

test('deployment requests fail closed before accepting or using provider credentials', async () => {
  let assetsCalled = false;
  const response = await worker.fetch(
    new Request('https://portal.evechain.example/api/deployments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.10' },
      body: JSON.stringify({
        provider: 'aws',
        credentials: { accessKeyId: 'must-not-be-used', secretAccessKey: 'must-not-be-used' }
      })
    }),
    {
      DB: { prepare: () => ({ bind: () => ({
        first: async () => null,
        run: async () => ({ success: true })
      }) }) },
      ASSETS: { fetch: async () => { assetsCalled = true; return new Response('unexpected'); } }
    }
  );

  assert.equal(response.status, 503);
  assert.equal(assetsCalled, false);
  const body = await response.json();
  assert.equal(body.code, 'BETA_TRUST_PACKAGE_NOT_CONFIGURED');
  assert.match(body.error, /No server was created/);
});

test('static site requests continue to be served by the assets binding', async () => {
  const response = await worker.fetch(request('/styles.css'), {
    ASSETS: { fetch: async received => new Response('served ' + new URL(received.url).pathname) }
  });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'served /styles.css');
});

test('unknown API routes do not fall through to static assets', async () => {
  let assetsCalled = false;
  const response = await worker.fetch(request('/api/not-implemented'), {
    ASSETS: { fetch: async () => { assetsCalled = true; return new Response('unexpected'); } }
  });

  assert.equal(response.status, 404);
  assert.equal(assetsCalled, false);
  const body = await response.json();
  assert.equal(body.code, 'API_ROUTE_NOT_FOUND');
});
