const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let preflightPassed = false;
let refreshTimer = null;
let toastTimer = null;
let nodeSnapshot = null;
let lastRefreshError = "";
let lastRenderedNodeError = "";
let operationPending = false;
let toastPreviousOverflow = null;
let networkReady = false;
let networkBootstrap = null;
let agentConnectAttempted = false;
const API_STORAGE_KEY = 'evechain-node-agent-url';
let apiBaseUrl = window.location.origin;
let sessionToken = null;
try {
  const savedAgentUrl = localStorage.getItem(API_STORAGE_KEY);
  if (savedAgentUrl) apiBaseUrl = normalizeAgentUrl(savedAgentUrl);
} catch {
  // Browser storage may be unavailable; keep the current-origin default.
}

// Codespaces cards can deep-link directly to their forwarded Node Agent.
// Only accept the normalized HTTPS origin; never place credentials in this URL.
try {
  const requestedAgent = new URLSearchParams(window.location.search).get("agent");
  if (requestedAgent) {
    apiBaseUrl = normalizeAgentUrl(requestedAgent);
    agentConnectAttempted = true;
    try { localStorage.setItem(API_STORAGE_KEY, apiBaseUrl); } catch {
      // The deep link still works for this page session.
    }
    window.history.replaceState({}, "", window.location.pathname);
  }
} catch {
  // A malformed deep link falls back to the normal manual connection flow.
}

function normalizeAgentUrl(value) {
  let parsed;
  try { parsed = new URL(String(value || '').trim()); } catch {
    throw new Error('Enter the full secure web address for your server, such as https://node.yourdomain.tld.');
  }
  const localHttp = parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]');
  if (parsed.protocol !== 'https:' && !localHttp) {
    throw new Error('Node Agent connections must use HTTPS. HTTP is permitted only for localhost testing.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.pathname !== '/' && parsed.pathname !== '')) {
    throw new Error('Enter only the server address, such as https://node.yourdomain.tld. Remove anything after the domain name.');
  }
  return parsed.origin;
}

async function api(path, options = {}) {
  const target = new URL(path, apiBaseUrl + '/');
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (sessionToken) headers.Authorization = 'Bearer ' + sessionToken;
  const response = await fetch(target.toString(), {
    credentials: apiBaseUrl === window.location.origin ? 'same-origin' : 'omit',
    ...options,
    headers
  });
  let payload = {};
  const contentType = response.headers.get('content-type') || '';
  if (path.startsWith('/api/') && !contentType.includes('application/json')) {
    throw new Error('The selected host did not return the Evechain Node Agent JSON API.');
  }
  try { payload = await response.json(); } catch {}
  if (payload.sessionToken) sessionToken = payload.sessionToken;
  if (!response.ok) {
    if (payload.code === 'NODE_AGENT_REQUIRED') {
      throw new Error('That address opens the public Evechain website, not your server management service. Enter the secure address created when the Node Agent was installed.');
    }
    if (response.status === 401 && path !== '/api/setup' && path !== '/api/recover') {
      sessionToken = null;
      showLogin();
    }
    throw new Error(payload.error || 'The server could not complete the request. Check the address and try again.');
  }
  return payload;
}

function hideToast() {
  const el = $('#toast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.classList.remove('show', 'running', 'error', 'success');
  el.setAttribute('aria-hidden', 'true');
  operationPending = false;
  document.body.style.overflow = toastPreviousOverflow ?? '';
  toastPreviousOverflow = null;
}

function narrateForEve(message, variant) {
  const text = String(message || '').trim();
  if (!text) return variant === 'error'
    ? "I couldn't complete this operation."
    : variant === 'success'
      ? "I've completed this operation."
      : "I'm working on this for you.";

  if (variant === 'running') {
    if (/^(i'm|i am|i've|i have)\b/i.test(text)) return text;
    if (/^[A-Za-z]+ing\b/.test(text)) return "I'm " + text.charAt(0).toLowerCase() + text.slice(1);
    return "I'm working on this for you. " + text;
  }
  if (variant === 'error') {
    return /^(i couldn't|i cannot|i can't|i'm sorry)\b/i.test(text)
      ? text
      : "I couldn't complete this operation. Here's what happened: " + text;
  }
  return /^(i've|i have)\b/i.test(text) ? text : "I've completed this for you. " + text;
}

function toast(message, variant = 'success') {
  const el = $('#toast');
  if (!el) return;
  clearTimeout(toastTimer);
  if (variant !== 'running') operationPending = false;
  if (toastPreviousOverflow === null) toastPreviousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  el.setAttribute('aria-hidden', 'false');
  el.classList.remove('running', 'error', 'success');
  el.classList.add('show', variant);

  $('#toast-label').textContent = 'EVE INTELLIGENCE';
  $('#toast-heading').textContent = variant === 'running'
    ? "I'm working on this for you."
    : variant === 'error'
      ? "I couldn't complete this operation."
      : "I've completed this for you.";
  $('#toast-state').textContent = variant === 'running'
    ? 'WORKING'
    : variant === 'error'
      ? 'NEEDS ATTENTION'
      : 'DONE';
  $('#toast-message').textContent = narrateForEve(message, variant);
  $('#toast-icon').innerHTML = variant === 'running'
    ? '<svg viewBox="0 0 20 20"><path d="M16.5 10a6.5 6.5 0 1 1-2-4.7"/><path d="M16.5 3.5v4h-4"/></svg>'
    : variant === 'error'
      ? '<svg viewBox="0 0 20 20"><path d="M10 2.5 18 17H2L10 2.5Z"/><path d="M10 7v4M10 14h.1"/></svg>'
      : '<svg viewBox="0 0 20 20"><path d="m4 10.5 4 4 8-9"/></svg>';
  const copy = $('#toast-copy');
  copy.classList.toggle('hidden', variant !== 'error');
  copy.innerHTML = '<svg viewBox="0 0 20 20"><rect x="7" y="6" width="9" height="11" rx="1.5"/><path d="M13 6V4.8A1.8 1.8 0 0 0 11.2 3H5.8A1.8 1.8 0 0 0 4 4.8v8.4A1.8 1.8 0 0 0 5.8 15H7"/></svg>';
  copy.title = 'Copy error details';
  if (variant === 'success') {
    toastTimer = setTimeout(hideToast, 3800);
  }
}

function showProcess(message) {
  operationPending = true;
  toast(message, 'running');
}

$('#toast-close').addEventListener('click', hideToast);
$('#toast-copy').addEventListener('click', async () => {
  const message = [
    $('#toast-label').textContent,
    $('#toast-heading').textContent,
    $('#toast-message').textContent
  ].filter(Boolean).join('\n\n');
  if (!message) return;
  const button = $('#toast-copy');
  try {
    await navigator.clipboard.writeText(message);
    button.innerHTML = '<svg viewBox="0 0 20 20"><path d="m4 10.5 4 4 8-9"/></svg>';
    button.title = 'Copied';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if ($('#toast').classList.contains('error')) {
        button.innerHTML = '<svg viewBox="0 0 20 20"><rect x="7" y="6" width="9" height="11" rx="1.5"/><path d="M13 6V4.8A1.8 1.8 0 0 0 11.2 3H5.8A1.8 1.8 0 0 0 4 4.8v8.4A1.8 1.8 0 0 0 5.8 15H7"/></svg>';
        button.title = 'Copy error details';
      }
    }, 1600);
  } catch {
    button.title = 'Clipboard access is unavailable';
  }
});

function hideStartPanels() {
  ['deploy-panel', 'connect-panel', 'provider-connect-panel'].forEach(id => $('#' + id).classList.add('hidden'));
  $('#backend-connect-form').classList.add('hidden');
}

function showDeployment() {
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  hideStartPanels();
  $('#deploy-panel').classList.remove('hidden');
  $('#setup-form').classList.add('hidden');
  $('#login-form').classList.add('hidden');
  $('#recovery-form').classList.add('hidden');
  $('#show-recovery').classList.add('hidden');
  $('#change-server').classList.add('hidden');
  clearInterval(refreshTimer);
}

async function loadDeploymentCapabilities() {
  const title = $('#deployment-status-title');
  const message = $('#deployment-status-message');
  title.textContent = 'Checking deployment availability';
  message.textContent = 'Checking which cloud providers can be connected from this deployment service.';
  try {
    const response = await fetch('/api/deployment/capabilities', {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store'
    });
    const result = await response.json();
    const enabledProviders = new Set((result.providers || []).filter(provider => provider.enabled).map(provider => provider.id));
    $('.provider-option[data-provider]').forEach(button => {
      const enabled = enabledProviders.has(button.dataset.provider);
      button.disabled = !enabled;
      const status = button.querySelector('.provider-status');
      if (status) status.textContent = enabled ? 'Connect account' : 'Coming soon';
    });
    if (result.ready === true && Array.isArray(result.providers) && result.providers.length > 0) {
      title.textContent = 'Cloud deployment is available';
      message.textContent = 'Supported provider integrations are ready. The deployment wizard will show the options enabled for this network.';
      $('#deployment-status').classList.add('ready');
      return result;
    }
    title.textContent = 'Cloud deployment is not enabled yet';
    message.textContent = result.reason ||
      'Provider integrations and verified Beta bootstrap configuration must be enabled before a paid server can be created. Do not enter cloud credentials yet.';
    $('#deployment-status').classList.remove('ready');
    return result;
  } catch {
    title.textContent = 'Deployment service unavailable';
    message.textContent = 'The deployment controller could not be reached. No cloud credentials are requested and no server has been created.';
    $('#deployment-status').classList.remove('ready');
    return null;
  }
}

function showConnect(message = '') {
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  hideStartPanels();
  $('#connect-panel').classList.remove('hidden');
  $('#backend-connect-form').classList.remove('hidden');
  $('#setup-form').classList.add('hidden');
  $('#login-form').classList.add('hidden');
  $('#recovery-form').classList.add('hidden');
  $('#show-recovery').classList.add('hidden');
  $('#change-server').classList.add('hidden');
  $('#backend-message').classList.add('hidden');
  $('#backend-connect-error').textContent = '';
  if (message) toast(message, 'error');
  $('#backend-url').value = apiBaseUrl;
  clearInterval(refreshTimer);
}

function showLogin() {
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  hideStartPanels();
  $('#setup-form').classList.add('hidden');
  $('#recovery-form').classList.add('hidden');
  $('#backend-message').classList.add('hidden');
  $('#login-form').classList.remove('hidden');
  $('#change-server').classList.remove('hidden');
  clearInterval(refreshTimer);
}

function showSetup() {
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  hideStartPanels();
  $('#login-form').classList.add('hidden');
  $('#recovery-form').classList.add('hidden');
  $('#show-recovery').classList.add('hidden');
  $('#backend-message').classList.add('hidden');
  $('#setup-form').classList.remove('hidden');
  $('#change-server').classList.remove('hidden');
  clearInterval(refreshTimer);
}

function showSetupUnavailable(message) {
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  hideStartPanels();
  $('#connect-panel').classList.remove('hidden');
  $('#login-form').classList.add('hidden');
  $('#setup-form').classList.add('hidden');
  $('#recovery-form').classList.add('hidden');
  $('#show-recovery').classList.add('hidden');
  $('#backend-message').classList.add('hidden');
  $('#backend-message').textContent = '';
  toast(message, 'error');
  $('#change-server').classList.remove('hidden');
  clearInterval(refreshTimer);
}

function showApp() {
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  if (operationPending) toast('Node Agent connection verified. The operator workspace is ready.');
  refreshAll();
  clearInterval(refreshTimer);
  refreshTimer = setInterval(refreshAll, 10000);
}

function navigate(view) {
  $$('.view').forEach(el => el.classList.remove('active-view'));
  const section = $('#view-' + view);
  if (section) section.classList.add('active-view');
  $$('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  const names = { overview: 'Overview', create: 'Create node', operations: 'Operations', network: 'Network identity' };
  $('#breadcrumb-current').textContent = names[view] || 'Overview';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (view === 'operations') loadLogs();
  if (view === 'network') loadProviderMetadata();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function shortValue(value, size = 22) {
  const text = String(value || '—');
  return text.length > size ? text.slice(0, Math.floor(size / 2)) + '…' + text.slice(-Math.floor(size / 2)) : text;
}

function setPill(element, label, variant) {
  element.textContent = label;
  element.className = 'pill ' + variant;
}

async function refreshBootstrap() {
  try {
    const result = await api('/api/bootstrap');
    const core = result.core || {};
    networkBootstrap = result.network || null;
    networkReady = core.ready === true && networkBootstrap?.ready === true;

    if (core.ready && networkBootstrap?.ready) {
      $('#core-status').textContent = 'CONFIG VERIFIED';
      $('#core-status').className = 'pill success';
      $('#setup-banner').classList.add('hidden');
      $('#beta-network-title').textContent = 'Shared Beta configuration verified';
      $('#beta-network-description').textContent =
        networkBootstrap.networkId + ' · ' + networkBootstrap.activeSigners +
        ' active signers · ' + networkBootstrap.bootstrapPeerCount +
        ' configured bootstrap peers · commitment ' + shortValue(networkBootstrap.genesisCommitment, 28);
    } else {
      $('#setup-banner').classList.remove('hidden');
      $('#core-status').textContent = core.ready ? 'NETWORK NOT READY' : 'NEEDS ATTENTION';
      $('#core-status').className = 'pill warning';
      $('.banner-copy strong').textContent = core.ready ?
        'The shared Beta network has not been configured on this host' :
        'The Evechain Core node runtime is not ready';
      $('.banner-copy p').textContent = core.ready ?
        (networkBootstrap?.reason || 'The canonical Beta genesis and approved peers are not available.') :
        (core.reason || 'Install a compatible, CI-verified Evechain Core checkout and compiled node binary.');
      $('#beta-network-title').textContent = core.ready ? 'Waiting for canonical network configuration' : 'Waiting for Evechain Core';
      $('#beta-network-description').textContent = core.ready ?
        (networkBootstrap?.reason || 'The server needs the canonical Beta genesis, pinned commitment and approved peer file.') :
        (core.reason || 'The Core binary and its build provenance must be ready before a node can be created.');
    }
    $('#preflight-button').disabled = !networkReady;
  } catch (error) {
    networkReady = false;
    $('#core-status').textContent = 'UNAVAILABLE';
    $('#core-status').className = 'pill danger';
    $('#beta-network-title').textContent = 'Node control backend unavailable';
    $('#beta-network-description').textContent = error.message;
    $('#preflight-button').disabled = true;
  }
}

function renderNode(node) {
  nodeSnapshot = node;
  const provisioned = node && node.provisioned;
  $('#empty-state').classList.toggle('hidden', provisioned);
  $('#node-overview').classList.toggle('hidden', !provisioned);
  $('#operations-empty').classList.toggle('hidden', provisioned);
  $('#operations-content').classList.toggle('hidden', !provisioned);
  $('#network-empty').classList.toggle('hidden', provisioned);
  $('#network-content').classList.toggle('hidden', !provisioned);

  if (!provisioned) {
    $('#ops-status').textContent = 'NO NODE';
    $('#ops-status').className = 'pill neutral';
    return;
  }

  const running = node.running === true;
  const ready = node.health && node.health.ready === true;
  $('#metric-status').textContent = running ? (ready ? 'Ready' : 'Starting') : 'Stopped';
  $('#metric-status-caption').textContent = running ? (ready ? 'Node API and storage responding' : 'Process is running; waiting for readiness') : 'Process is not running';
  const height = node.health?.height ?? node.network?.height;
  const peerCount = node.health?.connected_peers ?? node.network?.connected_peers;
  $('#metric-height').textContent = Number.isFinite(Number(height)) ? Number(height).toLocaleString() : '—';
  $('#metric-peers').textContent = peerCount == null ? '—' : String(peerCount);
  $('#detail-name').textContent = node.nodeName || '—';
  $('#detail-node-id').textContent = node.nodeId || '—';
  $('#detail-peer-id').textContent = node.peerId || '—';
  $('#detail-operator').textContent = node.operatorId || '—';
  $('#detail-network').textContent = node.networkId || '—';
  $('#detail-protocol').textContent = node.protocolVersion || '—';
  $('#detail-genesis').textContent = node.genesisCommitment || '—';
  $('#detail-state-root').textContent = node.health?.state_root || node.network?.state_root || '—';

  if (node.manifestApproved) setPill($('#network-verified'), 'MANIFEST APPROVED', 'success');
  else setPill($('#network-verified'), 'REGISTRATION PENDING', 'warning');
  if (ready) {
    setPill($('#health-pill'), 'READY', 'success');
    $('#health-fill').style.width = '100%';
    $('#health-message').textContent = 'Storage and node readiness checks are responding.';
  } else if (running) {
    setPill($('#health-pill'), 'STARTING / SYNCING', 'warning');
    $('#health-fill').style.width = '45%';
    $('#health-message').textContent = 'The process is up. Wait for peer connectivity and readiness.';
  } else {
    setPill($('#health-pill'), 'STOPPED', 'neutral');
    $('#health-fill').style.width = '0%';
    $('#health-message').textContent = 'Start the node to collect live health information.';
  }
  $('#health-updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
  $('#ops-node-name').textContent = node.nodeName || 'Evechain node';
  $('#ops-node-id').textContent = 'Node ID · ' + (node.nodeId || '—');
  setPill($('#ops-status'), running ? (ready ? 'RUNNING · READY' : 'RUNNING') : 'STOPPED', running ? (ready ? 'success' : 'warning') : 'neutral');
  setPill($('#manifest-status'), node.manifestApproved ? 'REGISTERED' : 'NOT REGISTERED', node.manifestApproved ? 'success' : 'warning');
  $('#start-button').disabled = running;
  $('#stop-button').disabled = !running;
  $('#restart-button').disabled = !running;
  $('#network-id').textContent = node.networkId || '—';
  $('#network-commitment').textContent = node.genesisCommitment || '—';
  $('#network-state-root').textContent = node.health?.state_root || node.network?.state_root || '—';
  $('#network-signer-hash').textContent = node.signerSetHash || '—';
  $('#network-protocol').textContent = node.protocolVersion || '—';
  $('#network-quorum').textContent = node.quorumThresholdBps == null ? '—' : (node.quorumThresholdBps / 100).toFixed(2) + '% (' + node.quorumThresholdBps + ' bps)';
  $('#network-signers').textContent = node.activeSigners == null ? '—' : String(node.activeSigners);
  if (node.lastError && node.lastError !== lastRenderedNodeError) {
    lastRenderedNodeError = node.lastError;
    toast(node.lastError, 'error');
  } else if (!node.lastError) {
    lastRenderedNodeError = '';
  }
}

async function refreshAll() {
  await refreshBootstrap();
  try {
    const node = await api('/api/node');
    lastRefreshError = '';
    renderNode(node);
  } catch (error) {
    if (error.message !== lastRefreshError) toast(error.message, 'error');
    lastRefreshError = error.message;
  }
}

async function loadLogs() {
  try {
    const data = await api('/api/logs');
    $('#node-logs').textContent = data.logs || 'No node logs available yet.';
    $('#node-logs').scrollTop = $('#node-logs').scrollHeight;
  } catch (error) {
    $('#node-logs').textContent = 'Node logs are temporarily unavailable.';
    toast(error.message, 'error');
  }
}

async function loadProviderMetadata() {
  if (!nodeSnapshot || !nodeSnapshot.provisioned) return;
  try {
    const metadata = await api('/api/provider-metadata');
    $('#provider-json').textContent = JSON.stringify(metadata, null, 2);
  } catch (error) {
    $('#provider-json').textContent = 'Provider metadata is temporarily unavailable.';
    toast(error.message, 'error');
  }
}

function formValues() {
  const passphrase = $('#node-passphrase').value;
  const confirm = $('#node-passphrase-confirm').value;
  if (passphrase !== confirm) throw new Error('The two passphrases do not match.');
  return Promise.resolve({
    operatorId: $('#operator-id').value.trim(),
    nodeName: $('#node-name').value.trim(),
    publicHost: $('#public-host').value.trim(),
    publicApiUrl: $('#public-api').value.trim(),
    p2pPort: Number($('#p2p-port').value),
    apiPort: Number($('#api-port').value),
    passphrase
  });
}

function invalidatePreflight() {
  preflightPassed = false;
  $('#create-button').disabled = true;
  $('#preflight-result').classList.add('hidden');
}
$('#create-form').addEventListener('input', invalidatePreflight);
$('#create-form').addEventListener('change', invalidatePreflight);

$('#preflight-button').addEventListener('click', async () => {
  if (!networkReady) return toast('The canonical Beta network is not ready on this host yet.', 'error');
  const button = $('#preflight-button');
  button.disabled = true;
  button.textContent = 'Validating…';
  $('#create-error').textContent = '';
  showProcess('Validating node configuration and checking the canonical Beta network…');
  try {
    const values = await formValues();
    const { passphrase: _nodePassphrase, ...preflightValues } = values;
    const result = await api('/api/preflight', { method: 'POST', body: JSON.stringify(preflightValues) });
    preflightPassed = true;
    $('#create-button').disabled = false;
    const net = result.network;
    $('#preflight-result').classList.remove('hidden', 'error');
    $('#preflight-result').textContent =
      '✓ Core verified the shared Beta genesis.\n' +
      'Network: ' + net.networkId + '\n' +
      'Genesis commitment: ' + net.genesisCommitment + '\n' +
      'Active signers: ' + net.activeSigners + ' · Quorum: ' + net.quorumThresholdBps + ' bps\n' +
      'Approved bootstrap peers: ' + result.bootstrapPeerCount + '\n\n' +
      result.warnings.map(item => '• ' + item).join('\n');
    toast('Preflight passed. Review the warnings before creating the node.');
  } catch (error) {
    preflightPassed = false;
    $('#create-button').disabled = true;
    $('#preflight-result').classList.add('hidden');
    toast(error.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Validate configuration';
  }
});

$('#create-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!preflightPassed) return;
  const button = $('#create-button');
  button.disabled = true;
  button.textContent = 'Provisioning identity and starting node…';
  $('#create-error').textContent = '';
  showProcess('Creating the encrypted node identity and requesting runtime startup…');
  try {
    const values = await formValues();
    const result = await api('/api/node', { method: 'POST', body: JSON.stringify(values) });
    $('#node-passphrase').value = '';
    $('#node-passphrase-confirm').value = '';
    preflightPassed = false;
    renderNode(result);
    navigate('overview');
    toast('Node identity provisioned. Runtime startup has been requested.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    button.disabled = !preflightPassed;
    button.textContent = 'Create and start node';
  }
});

async function nodeAction(action) {
  const labels = { start: 'Starting node…', stop: 'Stopping node gracefully…', restart: 'Restarting node…' };
  showProcess(labels[action]);
  try {
    const result = await api('/api/node/action', { method: 'POST', body: JSON.stringify({ action }) });
    renderNode(result);
    await loadLogs();
    toast('Node ' + action + ' request completed.');
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#start-button').addEventListener('click', () => nodeAction('start'));
$('#stop-button').addEventListener('click', () => nodeAction('stop'));
$('#restart-button').addEventListener('click', () => nodeAction('restart'));
$('#refresh-button').addEventListener('click', refreshAll);
$('#logs-refresh').addEventListener('click', loadLogs);

$('#manifest-button').addEventListener('click', async () => {
  const file = $('#manifest-file').files[0];
  if (!file) return toast('Select a quorum-signed NetworkManifest v2 JSON file.', 'error');
  if (file.size > 2 * 1024 * 1024) return toast('Manifest is larger than 2 MiB.', 'error');
  const button = $('#manifest-button');
  button.disabled = true;
  button.textContent = 'Verifying signatures…';
  $('#manifest-result').textContent = '';
  showProcess('Verifying the quorum signatures and installing the approved network manifest…');
  try {
    const result = await api('/api/node/manifest', {
      method: 'POST',
      body: JSON.stringify({ manifestJson: await file.text() })
    });
    $('#manifest-result').textContent = 'Manifest verified and installed. Hash: ' + result.manifestHash + ' · Sequence: ' + result.sequence;
    await refreshAll();
    toast('Approved network manifest installed.');
  } catch (error) {
    $('#manifest-result').textContent = '';
    toast(error.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Verify and install manifest';
  }
});

$('#copy-provider').addEventListener('click', async () => {
  const value = $('#provider-json').textContent;
  if (!value || value.startsWith('No node')) return;
  try { await navigator.clipboard.writeText(value); toast('Public provider record copied.'); }
  catch { toast('Clipboard access was blocked by the browser.', 'error'); }
});

$$('[data-view]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
$$('[data-go]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.go)));

$('#setup-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('#setup-error').textContent = '';
  const password = $('#setup-password').value;
  if (password !== $('#setup-password-confirm').value) {
    toast('The two passwords do not match.', 'error');
    return;
  }
  const button = $('#setup-form button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Creating administrator…';
  showProcess('Creating the first Node Agent administrator account…');
  try {
    await api('/api/setup', {
      method: 'POST',
      body: JSON.stringify({ token: $('#setup-token').value, password })
    });
    $('#setup-token').value = '';
    $('#setup-password').value = '';
    $('#setup-password-confirm').value = '';
    showApp();
    toast('Administrator created. Your console is ready.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Create administrator';
  }
});

$('#show-recovery').addEventListener('click', () => {
  $('#login-form').classList.add('hidden');
  $('#show-recovery').classList.add('hidden');
  $('#recovery-form').classList.remove('hidden');
  $('#recovery-error').textContent = '';
});

$('#back-to-login').addEventListener('click', () => {
  $('#recovery-form').classList.add('hidden');
  $('#login-form').classList.remove('hidden');
  $('#show-recovery').classList.remove('hidden');
});

$('#recovery-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('#recovery-error').textContent = '';
  const password = $('#recovery-password').value;
  if (password !== $('#recovery-password-confirm').value) {
    toast('The two passwords do not match.', 'error');
    return;
  }
  const button = $('#recovery-form button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Resetting administrator password…';
  showProcess('Verifying the recovery code and resetting the administrator password…');
  try {
    await api('/api/recover', {
      method: 'POST',
      body: JSON.stringify({
        token: $('#recovery-token').value,
        password
      })
    });
    $('#recovery-token').value = '';
    $('#recovery-password').value = '';
    $('#recovery-password-confirm').value = '';
    showApp();
    toast('Administrator password reset. The recovery token has been consumed.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Reset password';
  }
});

$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('#login-error').textContent = '';
  showProcess('Authenticating with the Node Agent…');
  try {
    await api('/api/session', { method: 'POST', body: JSON.stringify({ password: $('#login-password').value }) });
    $('#login-password').value = '';
    showApp();
  } catch (error) {
    toast(error.message, 'error');
  }
});
$('#logout-button').addEventListener('click', async () => {
  try { await api('/api/session', { method: 'DELETE', body: '{}' }); } catch {}
  sessionToken = null;
  showLogin();
});

$('#manage-existing-node').addEventListener('click', () => showConnect());
$('#connect-back-to-welcome').addEventListener('click', showDeployment);
$('#change-server').addEventListener('click', () => showConnect());

$('#backend-connect-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('#backend-connect-error').textContent = '';
  try {
    const selected = normalizeAgentUrl($('#backend-url').value);
    agentConnectAttempted = true;
    apiBaseUrl = selected;
    sessionToken = null;
    try { localStorage.setItem(API_STORAGE_KEY, selected); } catch {
      // The selected Agent still works for this page session without browser storage.
    }
    showProcess('Connecting to the Node Agent and checking its secure API…');
    await initialize();
  } catch (error) {
    toast(error.message, 'error');
  }
});


let selectedCloudProvider = null;

function showProviderConnect(providerId) {
  selectedCloudProvider = providerId;
  const labels = { digitalocean: 'DigitalOcean', hetzner: 'Hetzner Cloud', vultr: 'Vultr' };
  $('#deploy-panel').classList.add('hidden');
  $('#provider-connect-panel').classList.remove('hidden');
  $('#provider-connect-title').textContent = 'Connect ' + (labels[providerId] || 'cloud') + ' account';
  $('#provider-api-token').value = '';
  $('#provider-inspect-result').classList.add('hidden');
  $('#provider-inspect-error').textContent = '';
  $('#provider-api-token').focus();
}

$('#provider-grid').addEventListener('click', event => {
  const button = event.target.closest('button[data-provider]');
  if (!button || button.disabled) return;
  showProviderConnect(button.dataset.provider);
});

$('#provider-connect-back').addEventListener('click', () => {
  $('#provider-connect-panel').classList.add('hidden');
  $('#deploy-panel').classList.remove('hidden');
  selectedCloudProvider = null;
});

$('#provider-inspect-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!selectedCloudProvider) return;
  const submit = $('#provider-inspect-submit');
  const token = $('#provider-api-token').value.trim();
  $('#provider-inspect-error').textContent = '';
  $('#provider-inspect-result').classList.add('hidden');
  submit.disabled = true;
  submit.textContent = 'Verifying provider account…';
  showProcess('Verifying provider credentials and loading available server regions and plans…');
  try {
    const response = await fetch('/api/providers/' + encodeURIComponent(selectedCloudProvider) + '/inspect', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The provider account could not be verified.');
    const regions = (result.regions || []).slice(0, 12).map(x => x.name + ' (' + x.id + ')').join(', ');
    const plans = (result.plans || []).slice(0, 16).map(x =>
      x.name + ' — ' + (x.vcpus ?? '?') + ' vCPU, ' +
      (x.memoryMb ? Math.round(x.memoryMb / 1024) + ' GB RAM' : x.memoryGb ? x.memoryGb + ' GB RAM' : 'RAM not listed') +
      (x.priceMonthly ? ', ' + x.priceMonthly + '/month' : '')
    ).join('\n');
    const bootstrap = await fetch('/api/deployment/capabilities', { cache: 'no-store' }).then(r => r.json());
    $('#provider-inspect-result').textContent =
      result.name + ' account verified. ' + (result.account?.email || result.account?.account || '') +
      '\n\nAvailable regions: ' + (regions || 'No regions returned') +
      '\n\nAvailable server plans:\n' + (plans || 'No plans returned') +
      '\n\n' + (bootstrap.betaBootstrapReady
        ? 'The Beta bootstrap release is configured. Deployment availability is subject to the final provider creation checks.'
        : 'Account verification works, but VM creation remains locked until Evechain publishes and pins the canonical shared Beta genesis, network ID, commitment, bootstrap peers and exact software commits.');
    $('#provider-inspect-result').classList.remove('hidden');
    $('#provider-api-token').value = '';
    toast('Provider account verified. Review the available regions and server plans.');
  } catch (error) {
    toast(error.message, 'error');
    $('#provider-api-token').value = '';
  } finally {
    submit.disabled = false;
    submit.textContent = 'Verify account and load server options';
  }
});

async function initialize() {
  let savedAddress = false;
  try { savedAddress = Boolean(localStorage.getItem(API_STORAGE_KEY)); } catch {}

  if (!savedAddress && !agentConnectAttempted) {
    apiBaseUrl = window.location.origin;
    sessionToken = null;
    if (window.location.pathname.endsWith('/console.html') || window.location.pathname === '/console') {
      showConnect();
    } else {
      showDeployment();
      await loadDeploymentCapabilities();
    }
    return;
  }

  $('#backend-url').value = apiBaseUrl;
  try {
    const agent = await api('/api/healthz');
    if (agent.service !== 'evechain-node-agent' || agent.apiVersion !== 1 ||
        !Array.isArray(agent.capabilities) || !agent.capabilities.includes('remote-portal')) {
      throw new Error('This address is not an Evechain Node Agent. Check that you entered the server management address, not the public RPC address.');
    }
    const session = await api('/api/session');
    if (session.authenticated) {
      showApp();
    } else if (session.adminConfigured) {
      showLogin();
      $('#show-recovery').classList.toggle('hidden', !session.recoveryEnabled);
    } else if (session.setupEnabled) {
      showSetup();
    } else {
      showSetupUnavailable(
        'The node server is online, but administrator setup has not been enabled. Contact the person who deployed this server.'
      );
    }
  } catch (error) {
    showConnect(error.message || 'The node server could not be reached. Check the address and HTTPS connection.');
  }
}
initialize();

export {};
