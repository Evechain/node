const PROVIDERS = {
  digitalocean: {
    name: 'DigitalOcean',
    base: 'https://api.digitalocean.com/v2',
    auth: token => ({ Authorization: 'Bearer ' + token }),
    async validate(token) {
      const data = await call(this, token, '/account');
      if (!data.account?.uuid) throw new Error('DigitalOcean did not return an account identity.');
      return { account: data.account.uuid, email: data.account.email || null, status: data.account.status };
    },
    async catalog(token) {
      const [regions, sizes] = await Promise.all([
        call(this, token, '/regions?per_page=200'),
        call(this, token, '/sizes?per_page=200')
      ]);
      return {
        regions: (regions.regions || []).filter(x => x.available).map(x => ({ id: x.slug, name: x.name })),
        plans: (sizes.sizes || []).filter(x => x.available).map(x => ({
          id: x.slug, name: x.description || x.slug, vcpus: x.vcpus, memoryMb: x.memory,
          diskGb: x.disk, priceHourly: x.price_hourly, priceMonthly: x.price_monthly
        }))
      };
    }
  },
  hetzner: {
    name: 'Hetzner Cloud',
    base: 'https://api.hetzner.cloud/v1',
    auth: token => ({ Authorization: 'Bearer ' + token }),
    async validate(token) {
      const data = await call(this, token, '/servers?per_page=1');
      return { account: 'authorized-project', accessibleServers: data.meta?.pagination?.total_entries ?? null };
    },
    async catalog(token) {
      const [locations, types, images] = await Promise.all([
        call(this, token, '/locations'),
        call(this, token, '/server_types'),
        call(this, token, '/images?type=system&status=available&per_page=100')
      ]);
      return {
        regions: (locations.locations || []).map(x => ({ id: x.name, name: x.description || x.name })),
        plans: (types.server_types || []).filter(x => x.deprecated === false).map(x => ({
          id: x.name, name: x.description || x.name, vcpus: x.cores, memoryGb: x.memory,
          diskGb: x.disk, priceMonthly: x.prices?.[0]?.price_monthly?.gross || null
        })),
        images: (images.images || []).filter(x => x.name === 'ubuntu-24.04').map(x => ({ id: x.id, name: x.name }))
      };
    }
  },
  vultr: {
    name: 'Vultr',
    base: 'https://api.vultr.com/v2',
    auth: token => ({ Authorization: 'Bearer ' + token }),
    async validate(token) {
      const data = await call(this, token, '/account');
      return { account: data.account?.name || 'authorized-account', email: data.account?.email || null };
    },
    async catalog(token) {
      const [regions, plans, os] = await Promise.all([
        call(this, token, '/regions'),
        call(this, token, '/plans'),
        call(this, token, '/os')
      ]);
      return {
        regions: (regions.regions || []).filter(x => x.status === 'active').map(x => ({ id: x.id, name: x.city + ', ' + x.country })),
        plans: (plans.plans || []).filter(x => x.type === 'vc2' && x.monthly_cost).map(x => ({
          id: x.id, name: x.name, vcpus: x.vcpu_count, memoryMb: x.ram, diskGb: x.disk,
          priceMonthly: x.monthly_cost
        })),
        images: (os.os || []).filter(x => /Ubuntu 24\.04/i.test(x.name)).map(x => ({ id: x.id, name: x.name }))
      };
    }
  }
};

async function call(provider, token, endpoint, options = {}) {
  const response = await fetch(provider.base + endpoint, {
    method: options.method || 'GET',
    headers: {
      ...provider.auth(token),
      accept: 'application/json',
      ...(options.body ? { 'content-type': 'application/json' } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(15000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch {}
  if (!response.ok) {
    const message = data.message || data.error || data.errors?.[0]?.message || 'Provider API request failed.';
    throw new Error(providerErrorMessage(response.status, message));
  }
  return data;
}

function providerErrorMessage(status, message) {
  if (status === 401 || status === 403) return 'The provider rejected this API token or it lacks the required permissions. Check the token and its project/account scope.';
  if (status === 429) return 'The provider rate limit was reached. Wait briefly and try again.';
  if (status >= 500) return 'The cloud provider is temporarily unavailable. Try again later.';
  return String(message).slice(0, 240);
}

export function listProviders() {
  return Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.name, enabled: true }));
}

export async function inspectProvider(providerId, token) {
  const provider = PROVIDERS[providerId];
  if (!provider) throw new Error('That cloud provider is not supported by this deployment service yet.');
  if (typeof token !== 'string' || token.length < 12 || token.length > 4096 || /[\r\n]/.test(token)) {
    throw new Error('Enter a valid provider API token. The token is used only for this request and is not saved.');
  }
  const account = await provider.validate(token);
  const catalog = await provider.catalog(token);
  return { provider: providerId, name: provider.name, account, ...catalog };
}
