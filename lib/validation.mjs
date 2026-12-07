const RESERVED_HOSTS = new Set([
  'localhost', 'localhost.localdomain', 'example.com', 'example.org',
  'example.net', 'invalid', 'test'
]);

export function slugify(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function validateOperatorId(value) {
  const id = String(value ?? '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(id)) {
    throw new Error('Operator ID must be 3–64 letters, numbers, dots, underscores or hyphens.');
  }
  if (id.toLowerCase() === 'local-provisioning-lab') {
    throw new Error('The local lab operator ID cannot be used for shared Beta onboarding.');
  }
  return id;
}

export function validatePublicHost(value) {
  const host = String(value ?? '').trim().toLowerCase();
  if (!host || host.length > 253 || host.includes('://') || host.includes('/') || host.includes(':')) {
    throw new Error('Enter a public DNS hostname only, without a scheme, path or port.');
  }
  if (RESERVED_HOSTS.has(host) || host.endsWith('.example') || host.endsWith('.test') ||
      host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    throw new Error('A real public DNS hostname is required. Example and internal domains are not accepted.');
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const octets = host.split('.').map(Number);
    const privateOrReserved =
      octets[0] === 0 || octets[0] === 10 || octets[0] === 127 ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      octets[0] >= 224;
    if (octets.some(n => n < 0 || n > 255) || privateOrReserved) {
      throw new Error('The advertised IPv4 address must be globally routable.');
    }
    return host;
  }
  const labels = host.split('.');
  if (labels.length < 2 || labels.some(label =>
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  )) {
    throw new Error('Enter a valid fully qualified public DNS hostname.');
  }
  return host;
}

export function validateHttpsUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value ?? '').trim());
  } catch {
    throw new Error('Enter a valid public HTTPS RPC URL.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password ||
      parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('RPC URL must be an HTTPS origin, such as https://rpc.yourdomain.tld, without credentials, path, query or fragment.');
  }
  validatePublicHost(parsed.hostname);
  return parsed.origin;
}

export function validatePort(value, label) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(label + ' must be an integer between 1024 and 65535.');
  }
  return port;
}

function isPublicIpv4(value) {
  const parts = value.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51) ||
    (a === 203 && b === 0)
  );
}

export function validateBootstrapPeer(value) {
  const peer = String(value ?? '').trim();
  const parts = peer.split('/').filter(Boolean);
  if (parts.length !== 6 || parts[0] !== 'dns4' && parts[0] !== 'ip4' ||
      parts[2] !== 'tcp' || parts[4] !== 'p2p') {
    throw new Error('Each bootstrap peer must use /dns4/HOST/tcp/PORT/p2p/PEER_ID or /ip4/PUBLIC_IP/tcp/PORT/p2p/PEER_ID.');
  }
  if (parts[0] === 'dns4') validatePublicHost(parts[1]);
  if (parts[0] === 'ip4' && !isPublicIpv4(parts[1])) {
    throw new Error('Bootstrap peer IPv4 addresses must be globally routable.');
  }
  const port = Number(parts[3]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Bootstrap peer TCP port is invalid.');
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{20,100}$/.test(parts[5])) {
    throw new Error('Bootstrap peer must include its real libp2p Peer ID.');
  }
  return peer;
}

export function validateBootstrapPeers(values) {
  const peers = [...new Set((Array.isArray(values) ? values : [])
    .map(value => validateBootstrapPeer(value)))];
  if (peers.length < 2) {
    throw new Error('A shared Beta node needs at least two distinct approved bootstrap peers.');
  }
  return peers;
}

export function validateGenesisDocument(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Genesis must be a JSON object.');
  }
  if (String(value.profile ?? '').toUpperCase() !== 'BETA') {
    throw new Error('Only the canonical BETA profile can be provisioned by this console.');
  }
  const networkId = String(value.network_id ?? '').trim();
  if (!networkId || /sandbox|local|lab/i.test(networkId)) {
    throw new Error('Genesis must contain the permanent shared Beta network ID, not a local or lab ID.');
  }
  if (!value.protocol_version || !Array.isArray(value.initial_signers)) {
    throw new Error('Genesis is missing protocol_version or initial_signers.');
  }
  const active = value.initial_signers.filter(s => s && s.active === true && Number(s.weight) > 0);
  if (active.length < 4) {
    throw new Error('Shared Beta genesis must contain at least four active weighted signers.');
  }
  const ids = active.map(s => s.node_id);
  if (ids.some(v => typeof v !== 'string' || !v) || new Set(ids).size !== ids.length) {
    throw new Error('Active genesis signers must have unique, non-empty node identities.');
  }
  if (!value.drain_policy || typeof value.drain_policy !== 'object') {
    throw new Error('Genesis is missing its committed transfer drain policy.');
  }
  return { networkId, protocolVersion: String(value.protocol_version), profile: 'BETA' };
}

export function validateCreateRequest(body) {
  const operatorId = validateOperatorId(body.operatorId);
  const publicHost = validatePublicHost(body.publicHost);
  const publicApiUrl = validateHttpsUrl(body.publicApiUrl);
  const p2pPort = validatePort(body.p2pPort, 'P2P port');
  const apiPort = validatePort(body.apiPort, 'Local API port');
  if (p2pPort === apiPort) throw new Error('P2P and local API ports must be different.');
  const bootstrapPeers = validateBootstrapPeers(body.bootstrapPeers);
  const passphrase = String(body.passphrase ?? '');
  if (passphrase.length < 20 || passphrase.length > 512 || /[\r\n\0]/.test(passphrase)) {
    throw new Error('Choose a passphrase of at least 20 characters. Newlines and null bytes are not allowed.');
  }
  const name = String(body.nodeName ?? 'Evechain Beta RPC').trim().slice(0, 80);
  if (!name) throw new Error('Node name is required.');
  const genesis = String(body.genesisJson ?? '');
  if (!genesis || Buffer.byteLength(genesis, 'utf8') > 5 * 1024 * 1024) {
    throw new Error('Upload a canonical genesis JSON file no larger than 5 MiB.');
  }
  let genesisDocument;
  try { genesisDocument = JSON.parse(genesis); } catch { throw new Error('Genesis file is not valid JSON.'); }
  const network = validateGenesisDocument(genesisDocument);
  return {
    operatorId, publicHost, publicApiUrl, p2pPort, apiPort, bootstrapPeers,
    passphrase, nodeName: name, genesisJson: JSON.stringify(genesisDocument, null, 2) + '\n',
    network
  };
}
