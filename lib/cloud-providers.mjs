import { EXTRA_PROVIDERS } from "./cloud-providers-extra.mjs";

const PROVIDERS = {
  digitalocean: {
    name: 'DigitalOcean',
    credentialHint: 'Create a DigitalOcean personal access token with read access to account, regions and sizes and write access to create and delete Droplets. Evechain creates one Ubuntu server only after you confirm the machine and provider billing.',
    documentationUrl: 'https://docs.digitalocean.com/reference/api/api/',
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
    },
    async createServer(token, request) {
      const name = String(request.name || "").slice(0, 63);
      const region = String(request.region || "");
      const size = String(request.plan || "");
      if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(name) || !region || !size || typeof request.userData !== "string") {
        throw new Error("DigitalOcean server parameters are incomplete.");
      }
      const result = await call(this, token, "/droplets", {
        method: "POST",
        body: {
          name,
          region,
          size,
          image: "ubuntu-24-04-x64",
          backups: false,
          ipv6: true,
          monitoring: true,
          user_data: request.userData,
          tags: ["evechain", "evechain-node"]
        }
      });
      const droplet = result.droplet;
      if (!droplet?.id) throw new Error("DigitalOcean accepted the request without returning a Droplet ID.");
      const publicIpv4 = (droplet.networks?.v4 || []).find(item => item.type === "public")?.ip_address || null;
      return { id: String(droplet.id), status: droplet.status || "new", publicIpv4, publicIpv6: (droplet.networks?.v6 || []).find(item => item.type === "public")?.ip_address || null };
    },
    async getServer(token, resourceId) {
      const id = String(resourceId || "");
      if (!/^\d{1,20}$/.test(id)) throw new Error("Invalid DigitalOcean Droplet ID.");
      const result = await call(this, token, "/droplets/" + id);
      const droplet = result.droplet;
      if (!droplet?.id) throw new Error("DigitalOcean did not return the requested Droplet.");
      return {
        id: String(droplet.id),
        status: droplet.status || "unknown",
        publicIpv4: (droplet.networks?.v4 || []).find(item => item.type === "public")?.ip_address || null,
        publicIpv6: (droplet.networks?.v6 || []).find(item => item.type === "public")?.ip_address || null
      };
    },
    async deleteServer(token, resourceId) {
      const id = String(resourceId || "");
      if (!/^\d{1,20}$/.test(id)) throw new Error("Invalid DigitalOcean Droplet ID.");
      await call(this, token, "/droplets/" + id, { method: "DELETE" });
      return { id, deleted: true };
    }
  },
  hetzner: {
    name: 'Hetzner Cloud',
    credentialHint: 'Create a Hetzner Cloud API token with Read and Write permissions for servers. Evechain creates and deletes only the server IDs recorded for your deployments.',
    documentationUrl: 'https://docs.hetzner.cloud/',
    base: 'https://api.hetzner.cloud/v1',
    auth: token => ({ Authorization: 'Bearer ' + token }),
    async validate(token) {
      const data = await call(this, token, '/servers?per_page=1');
      return { account: 'authorized-project', accessibleServers: data.meta?.pagination?.total_entries ?? null };
    },
    async catalog(token) {
      const [locations, types, images, pricing] = await Promise.all([
        call(this, token, '/locations'),
        call(this, token, '/server_types'),
        call(this, token, '/images?type=system&status=available&per_page=100'),
        call(this, token, '/pricing')
      ]);
      const priceByType = new Map((pricing.pricing?.server_types || []).map(item => [item.name, item.prices || []]));
      return {
        currency: pricing.pricing?.currency || null,
        regions: (locations.locations || []).map(x => ({ id: x.name, name: x.description || x.name })),
        plans: (types.server_types || []).filter(x => x.deprecated === false).map(x => ({
          id: x.name,
          name: x.description || x.name,
          vcpus: x.cores,
          memoryGb: x.memory,
          diskGb: x.disk,
          prices: (priceByType.get(x.name) || x.prices || []).map(price => ({
            region: price.location,
            monthly: Number(price.price_monthly?.gross || 0),
            hourly: Number(price.price_hourly?.gross || 0)
          }))
        })),
        images: (images.images || []).filter(x => x.name === 'ubuntu-24.04').map(x => ({ id: x.id, name: x.name }))
      };
    },
    async createServer(token, request) {
      const name = String(request.name || "").slice(0, 63);
      const location = String(request.region || "");
      const serverType = String(request.plan || "");
      if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(name) || !location || !serverType || typeof request.userData !== "string") {
        throw new Error("Hetzner Cloud server parameters are incomplete.");
      }
      const result = await call(this, token, "/servers", {
        method: "POST",
        body: {
          name,
          location,
          server_type: serverType,
          image: "ubuntu-24.04",
          start_after_create: true,
          user_data: request.userData,
          labels: { managed_by: "evechain", deployment: String(request.deploymentId || "").slice(0, 63) }
        }
      });
      const server = result.server;
      if (!server?.id) throw new Error("Hetzner accepted the request without returning a server ID.");
      return {
        id: String(server.id),
        status: server.status || "initializing",
        publicIpv4: server.public_net?.ipv4?.ip || null,
        publicIpv6: server.public_net?.ipv6?.ip || null
      };
    },
    async getServer(token, resourceId) {
      const id = String(resourceId || "");
      if (!/^\d{1,20}$/.test(id)) throw new Error("Invalid Hetzner server ID.");
      const result = await call(this, token, "/servers/" + id);
      const server = result.server;
      if (!server?.id) throw new Error("Hetzner did not return the requested server.");
      return {
        id: String(server.id),
        status: server.status || "unknown",
        publicIpv4: server.public_net?.ipv4?.ip || null,
        publicIpv6: server.public_net?.ipv6?.ip || null
      };
    },
    async deleteServer(token, resourceId) {
      const id = String(resourceId || "");
      if (!/^\d{1,20}$/.test(id)) throw new Error("Invalid Hetzner server ID.");
      await call(this, token, "/servers/" + id, { method: "DELETE" });
      return { id, deleted: true };
    }
  },
  vultr: {
    name: 'Vultr',
    credentialHint: 'Create a Vultr API key and limit access to read-only account, region, plan and operating-system information where available.',
    documentationUrl: 'https://www.vultr.com/api/',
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
  },
  linode: {
    name: 'Akamai Cloud (Linode)',
    credentialHint: 'Create a limited-scope Linode personal access token with read-only account, region and Linode type permissions.',
    documentationUrl: 'https://techdocs.akamai.com/linode-api/reference/api',
    base: 'https://api.linode.com/v4',
    auth: token => ({ Authorization: 'Bearer ' + token }),
    async validate(token) {
      const data = await call(this, token, '/account');
      return {
        account: data.company || data.email || 'authorized-account',
        email: data.email || null,
        active: data.active ?? null
      };
    },
    async catalog(token) {
      const [regions, types] = await Promise.all([
        call(this, token, '/regions?page_size=500'),
        call(this, token, '/linode/types?page_size=500')
      ]);
      return {
        regions: (regions.data || []).filter(x => x.status === 'ok' || x.status === 'unstable' || !x.status).map(x => ({
          id: x.id, name: x.label || x.id
        })),
        plans: (types.data || []).filter(x => x.class !== 'gpu' && x.deprecated !== true).map(x => ({
          id: x.id, name: x.label || x.id, vcpus: x.vcpus, memoryMb: x.memory,
          diskGb: Math.round((x.disk || 0) / 1024),
          priceMonthly: x.price?.monthly ?? null, priceHourly: x.price?.hourly ?? null
        }))
      };
    }
  },
  upcloud: {
    name: 'UpCloud',
    base: 'https://api.upcloud.com/1.3',
    credentialFormat: 'token',
    credentialHint: 'Create a scoped API token in UpCloud Account → API tokens. Legacy Basic Auth is also supported as JSON: {"username":"API_SUBACCOUNT","password":"API_PASSWORD"}.',
    documentationUrl: 'https://developers.upcloud.com/api/1.3/getting-started',
    parseCredentials(raw) {
      const value = raw.trim();
      if (!value.startsWith('{')) return value;
      let credentials;
      try { credentials = JSON.parse(value); } catch { throw new Error('UpCloud Basic Auth credentials must be a valid JSON object.'); }
      if (!credentials || typeof credentials.username !== 'string' || typeof credentials.password !== 'string' || !credentials.username.trim() || !credentials.password.trim())
        throw new Error('UpCloud Basic Auth JSON must include username and password.');
      return credentials;
    },
    auth: credentials => typeof credentials === 'string'
      ? ({ Authorization: 'Bearer ' + credentials })
      : ({ Authorization: 'Basic ' + btoa(credentials.username + ':' + credentials.password) }),
    async validate(credentials) {
      const data = await call(this, credentials, '/account');
      const account = data.account || {};
      return {
        account: account.username || account.email || credentials.username,
        email: account.email || null,
        credits: account.credits ?? null
      };
    },
    async catalog(credentials) {
      const [zones, plans] = await Promise.all([
        call(this, credentials, '/zone'),
        call(this, credentials, '/plan')
      ]);
      return {
        regions: (zones.zones?.zone || []).filter(x => x.public !== 'no').map(x => ({
          id: x.id, name: x.description || x.id
        })),
        plans: (plans.plans?.plan || []).filter(x => x.core_number && x.memory_amount).map(x => ({
          id: x.name, name: x.name, vcpus: Number(x.core_number),
          memoryMb: Number(x.memory_amount),
          diskGb: Number(x.storage_size) || null,
          priceMonthly: null
        }))
      };
    }
  },
  scaleway: {
    name: 'Scaleway',
    credentialHint: 'Create a Scaleway API key with read-only permissions for Instance resources. The key is sent as X-Auth-Token.',
    documentationUrl: 'https://www.scaleway.com/en/developers/api/',
    base: 'https://api.scaleway.com',
    auth: token => ({ 'X-Auth-Token': token }),
    async validate(token) {
      const data = await call(this, token, '/instance/v1/zones/fr-par-1/servers');
      return {
        account: 'authorized-project',
        accessibleServers: data.servers?.length ?? data.servers?.total_count ?? null
      };
    },
    async catalog(token) {
      const zones = [
        ['fr-par-1', 'Paris 1'], ['fr-par-2', 'Paris 2'], ['fr-par-3', 'Paris 3'],
        ['nl-ams-1', 'Amsterdam 1'], ['nl-ams-2', 'Amsterdam 2'], ['nl-ams-3', 'Amsterdam 3'],
        ['pl-waw-1', 'Warsaw 1'], ['pl-waw-2', 'Warsaw 2'], ['pl-waw-3', 'Warsaw 3'],
        ['it-mil-1', 'Milan 1']
      ];
      const results = await Promise.all(zones.map(async ([id, name]) => {
        try {
          const data = await call(this, token, '/instance/v2alpha1/zones/' + id + '/server-types?page_size=100');
          return { id, name, types: data.server_types || [] };
        } catch {
          return null;
        }
      }));
      const available = results.filter(Boolean);
      const unique = new Map();
      for (const zone of available) {
        for (const type of zone.types) {
          if (!unique.has(type.name)) unique.set(type.name, type);
        }
      }
      return {
        regions: available.map(({ id, name }) => ({ id, name })),
        plans: [...unique.values()].map(x => ({
          id: x.name, name: x.name, vcpus: x.ncpus ?? x.ncores ?? null,
          memoryMb: x.ram ? Math.round(x.ram / 1024 / 1024) : null,
          diskGb: x.volumes?.[0]?.min_size ?? null,
          priceMonthly: null
        }))
      };
    }
  }
};

Object.assign(PROVIDERS, EXTRA_PROVIDERS);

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
  return Object.entries(PROVIDERS).map(([id, provider]) => ({
    id,
    name: provider.name,
    enabled: true,
    credentialFormat: provider.credentialFormat || "token",
    credentialHint: provider.credentialHint || "Create a provider API token with the minimum read-only permissions needed.",
    documentationUrl: provider.documentationUrl || null,
    catalogMode: provider.catalogMode || (provider.inventoryOnly ? "inventory" : "plans"),
    serverProvisioning: typeof provider.createServer === "function" && typeof provider.getServer === "function" && typeof provider.deleteServer === "function",
    sandboxProvisioning: typeof provider.createSandbox === "function" && typeof provider.sandboxStatus === "function" && typeof provider.startSandbox === "function" && typeof provider.resumeSandbox === "function" && typeof provider.pauseSandbox === "function" && typeof provider.stopSandbox === "function" && typeof provider.deleteSandbox === "function"
  }));
}

export async function inspectProvider(providerId, rawCredentials, options = {}) {
  const provider = PROVIDERS[providerId];
  if (!provider) throw new Error("That cloud provider is not supported by this deployment service yet.");
  if (typeof rawCredentials !== "string" || rawCredentials.length < 8 || rawCredentials.length > 16384) {
    throw new Error("Enter the provider credentials shown in the connection instructions. Credentials are used only for this request and are not saved.");
  }
  let credentials;
  if (typeof provider.parseCredentials === "function") {
    credentials = provider.parseCredentials(rawCredentials, options);
  } else {
    if (rawCredentials.length < 12 || /[\r\n]/.test(rawCredentials)) {
      throw new Error("Enter a valid provider API token. The token is used only for this request and is not saved.");
    }
    credentials = rawCredentials.trim();
  }
  const isDaytonaAuto = providerId === "daytona" &&
    options.apiVersion !== "v0" && options.apiVersion !== "v2";
  let effectiveOptions = providerId === "daytona"
    ? {
        ...options,
        apiVersion: isDaytonaAuto
          ? (credentials.startsWith("dtn_") ? "v2" : "v0")
          : options.apiVersion,
        autoDetect: isDaytonaAuto
      }
    : options;

  let account;
  let catalog;
  try {
    account = await provider.validate(credentials, effectiveOptions);
    catalog = await provider.catalog(credentials, effectiveOptions);
  } catch (primaryError) {
    const canTryV0Compatibility =
      providerId === "daytona" &&
      isDaytonaAuto &&
      effectiveOptions.apiVersion === "v2" &&
      Number(primaryError?.status || 0) === 401 &&
      primaryError?.endpoint === "/api-keys/current" &&
      Number(primaryError?.sandboxProbeStatus || 0) === 401;

    if (!canTryV0Compatibility) throw primaryError;

    // Daytona project API keys default to sync_to_v0=true. If v2 rejects a
    // dtn_ key on authentication, probe the documented v0 organization API
    // before declaring the key unusable. This is safe only in automatic mode;
    // explicit v2 selection never silently switches API generations.
    const fallbackOptions = {
      ...effectiveOptions,
      apiVersion: "v0",
      autoDetect: false
    };
    try {
      account = await provider.validate(credentials, fallbackOptions);
      catalog = await provider.catalog(credentials, fallbackOptions);
      effectiveOptions = fallbackOptions;
    } catch (fallbackError) {
      const primaryMessage = primaryError instanceof Error ? primaryError.message : String(primaryError);
      const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
      throw Object.assign(new Error(
        primaryMessage +
        " Automatic compatibility check: Daytona also rejected the same key on its documented v0 organization API. " +
        fallbackMessage
      ), {
        status: fallbackError?.status || primaryError?.status || 401,
        primaryApiVersion: "v2",
        fallbackApiVersion: "v0"
      });
    }
  }
  return {
    provider: providerId,
    name: provider.name,
    account,
    catalogMode: provider.catalogMode || (provider.inventoryOnly || catalog.inventoryOnly ? "inventory" : "plans"),
    apiVersion: catalog.apiVersion || account?.apiVersion || effectiveOptions.apiVersion || null,
    ...catalog,
    keyName: catalog.keyName ?? account?.keyName ?? null,
    keyCreatedAt: catalog.keyCreatedAt ?? account?.keyCreatedAt ?? null,
    keyExpiresAt: catalog.keyExpiresAt ?? account?.keyExpiresAt ?? null,
    keyLastUsedAt: catalog.keyLastUsedAt ?? account?.keyLastUsedAt ?? null,
    organizationId: catalog.organizationId ?? account?.organizationId ?? null,
    permissions: catalog.permissions ?? account?.permissions ?? null,
    projectPermissions: catalog.projectPermissions ?? account?.projectPermissions ?? null,
    introspectionUnavailable: catalog.introspectionUnavailable ?? account?.introspectionUnavailable ?? false,
    introspectionWarning: catalog.introspectionWarning ?? account?.introspectionWarning ?? null
  };
}


export async function runProviderSessionAction(providerId, rawCredentials, action, resourceId, options = {}) {
  const provider = PROVIDERS[providerId];
  const supportedActions = ["startSession", "sessionStatus", "listActiveSessions", "createNodeRunner", "createSandbox", "sandboxStatus", "startSandbox", "resumeSandbox", "pauseSandbox", "stopSandbox", "deleteSandbox"];
  if (!provider || !supportedActions.includes(action) || typeof provider[action] !== "function") {
    throw new Error("This provider does not support the requested compute action.");
  }
  if (typeof rawCredentials !== "string" || rawCredentials.length < 8 || rawCredentials.length > 16384) {
    throw new Error("Enter your provider credentials again. Credentials are used only for this request and are not saved.");
  }
  let credentials;
  if (typeof provider.parseCredentials === "function") {
    credentials = provider.parseCredentials(rawCredentials);
  } else {
    throw new Error("This provider requires a supported credential bundle.");
  }
  return provider[action](credentials, resourceId, options);
}


export async function runProviderServerAction(providerId, rawCredentials, action, input) {
  const provider = PROVIDERS[providerId];
  const supportedActions = ["createServer", "getServer", "deleteServer"];
  if (!provider || !supportedActions.includes(action) || typeof provider[action] !== "function") {
    throw new Error("This provider does not support real virtual-machine provisioning.");
  }
  if (typeof rawCredentials !== "string" || rawCredentials.length < 8 || rawCredentials.length > 16384) {
    throw new Error("The saved provider authorization is invalid. Reconnect the provider and try again.");
  }
  const credentials = typeof provider.parseCredentials === "function"
    ? provider.parseCredentials(rawCredentials)
    : rawCredentials.trim();
  return provider[action](credentials, input);
}
