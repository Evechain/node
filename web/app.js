const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let preflightPassed = false;
let refreshTimer = null;
let toastTimer = null;
let nodeSnapshot = null;

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    if (response.status === 401) showLogin();
    throw new Error(payload.error || 'Request failed with HTTP ' + response.status);
  }
  return payload;
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}

function showLogin() {
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  clearInterval(refreshTimer);
}

function showApp() {
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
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
    if (core.ready) {
      $('#core-status').textContent = 'CORE READY';
      $('#core-status').className = 'pill success';
      $('#setup-banner').classList.add('hidden');
    } else {
      $('#core-status').textContent = 'ACTION REQUIRED';
      $('#core-status').className = 'pill warning';
      $('#setup-banner').classList.remove('hidden');
      $('.banner-copy strong').textContent = 'Core node binary is not ready';
      $('.banner-copy p').textContent = core.reason || 'Configure a compatible Core source checkout and compiled node binary.';
    }
  } catch (error) {
    $('#core-status').textContent = 'UNAVAILABLE';
    $('#core-status').className = 'pill danger';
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
  $('#metric-height').textContent = node.network && Number.isFinite(Number(node.network.height)) ? Number(node.network.height).toLocaleString() : '—';
  $('#metric-peers').textContent = node.health && node.health.connected_peers != null ? String(node.health.connected_peers) : '—';
  $('#detail-name').textContent = node.nodeName || '—';
  $('#detail-node-id').textContent = node.nodeId || '—';
  $('#detail-peer-id').textContent = node.peerId || '—';
  $('#detail-operator').textContent = node.operatorId || '—';
  $('#detail-network').textContent = node.networkId || '—';
  $('#detail-protocol').textContent = node.protocolVersion || '—';
  $('#detail-genesis').textContent = node.genesisCommitment || '—';
  $('#detail-state-root').textContent = node.network && node.network.state_root ? node.network.state_root : '—';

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
  $('#network-state-root').textContent = node.network && node.network.state_root ? node.network.state_root : '—';
  $('#network-signer-hash').textContent = node.signerSetHash || '—';
  $('#network-protocol').textContent = node.protocolVersion || '—';
  $('#network-quorum').textContent = node.quorumThresholdBps == null ? '—' : (node.quorumThresholdBps / 100).toFixed(2) + '% (' + node.quorumThresholdBps + ' bps)';
  $('#network-signers').textContent = node.activeSigners == null ? '—' : String(node.activeSigners);
  if (node.lastError) toast(node.lastError);
}

async function refreshAll() {
  await refreshBootstrap();
  try {
    const node = await api('/api/node');
    renderNode(node);
  } catch (error) {
    toast(error.message);
  }
}

async function loadLogs() {
  try {
    const data = await api('/api/logs');
    $('#node-logs').textContent = data.logs || 'No node logs available yet.';
    $('#node-logs').scrollTop = $('#node-logs').scrollHeight;
  } catch (error) {
    $('#node-logs').textContent = error.message;
  }
}

async function loadProviderMetadata() {
  if (!nodeSnapshot || !nodeSnapshot.provisioned) return;
  try {
    const metadata = await api('/api/provider-metadata');
    $('#provider-json').textContent = JSON.stringify(metadata, null, 2);
  } catch (error) {
    $('#provider-json').textContent = error.message;
  }
}

async function fileText(input) {
  const file = input.files && input.files[0];
  if (!file) return '';
  if (file.size > 5 * 1024 * 1024) throw new Error('File is larger than 5 MiB.');
  return file.text();
}

function formValues() {
  const passphrase = $('#node-passphrase').value;
  const confirm = $('#node-passphrase-confirm').value;
  if (passphrase !== confirm) throw new Error('The two passphrases do not match.');
  return Promise.all([fileText($('#genesis-file'))]).then(([genesisJson]) => ({
    operatorId: $('#operator-id').value.trim(),
    nodeName: $('#node-name').value.trim(),
    publicHost: $('#public-host').value.trim(),
    publicApiUrl: $('#public-api').value.trim(),
    p2pPort: Number($('#p2p-port').value),
    apiPort: Number($('#api-port').value),
    bootstrapPeers: $('#bootstrap-peers').value.split(/\r?\n|,/).map(v => v.trim()).filter(Boolean),
    passphrase,
    genesisJson
  }));
}

function invalidatePreflight() {
  preflightPassed = false;
  $('#create-button').disabled = true;
  $('#preflight-result').classList.add('hidden');
}
$('#create-form').addEventListener('input', invalidatePreflight);
$('#create-form').addEventListener('change', invalidatePreflight);
$('#genesis-file').addEventListener('change', () => {
  const file = $('#genesis-file').files[0];
  $('#genesis-file-name').textContent = file ? file.name + ' · ' + Math.ceil(file.size / 1024) + ' KiB' : 'No genesis file selected';
});

$('#preflight-button').addEventListener('click', async () => {
  const button = $('#preflight-button');
  button.disabled = true;
  button.textContent = 'Validating…';
  $('#create-error').textContent = '';
  try {
    const values = await formValues();
    const result = await api('/api/preflight', { method: 'POST', body: JSON.stringify(values) });
    preflightPassed = true;
    $('#create-button').disabled = false;
    const net = result.network;
    $('#preflight-result').classList.remove('hidden', 'error');
    $('#preflight-result').textContent =
      '✓ Core verified the shared Beta genesis.\n' +
      'Network: ' + net.networkId + '\n' +
      'Genesis commitment: ' + net.genesisCommitment + '\n' +
      'Active signers: ' + net.activeSigners + ' · Quorum: ' + net.quorumThresholdBps + ' bps\n' +
      'Bootstrap peers: ' + result.bootstrapPeers.length + '\n\n' +
      result.warnings.map(item => '• ' + item).join('\n');
    toast('Preflight passed. Review the warnings before creating the node.');
  } catch (error) {
    preflightPassed = false;
    $('#create-button').disabled = true;
    $('#preflight-result').classList.remove('hidden');
    $('#preflight-result').classList.add('error');
    $('#preflight-result').textContent = error.message;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Validate configuration <span>↗</span>';
  }
});

$('#create-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!preflightPassed) return;
  const button = $('#create-button');
  button.disabled = true;
  button.textContent = 'Provisioning identity and starting node…';
  $('#create-error').textContent = '';
  try {
    const values = await formValues();
    const result = await api('/api/node', { method: 'POST', body: JSON.stringify(values) });
    $('#node-passphrase').value = '';
    $('#node-passphrase-confirm').value = '';
    $('#genesis-file').value = '';
    preflightPassed = false;
    renderNode(result);
    navigate('overview');
    toast('Node identity provisioned. Runtime startup has been requested.');
  } catch (error) {
    $('#create-error').textContent = error.message;
  } finally {
    button.disabled = !preflightPassed;
    button.innerHTML = 'Create and start node <span>→</span>';
  }
});

async function nodeAction(action) {
  const labels = { start: 'Starting node…', stop: 'Stopping node gracefully…', restart: 'Restarting node…' };
  toast(labels[action]);
  try {
    const result = await api('/api/node/action', { method: 'POST', body: JSON.stringify({ action }) });
    renderNode(result);
    await loadLogs();
    toast('Node ' + action + ' request completed.');
  } catch (error) {
    toast(error.message);
  }
}
$('#start-button').addEventListener('click', () => nodeAction('start'));
$('#stop-button').addEventListener('click', () => nodeAction('stop'));
$('#restart-button').addEventListener('click', () => nodeAction('restart'));
$('#refresh-button').addEventListener('click', refreshAll);
$('#logs-refresh').addEventListener('click', loadLogs);

$('#manifest-button').addEventListener('click', async () => {
  const file = $('#manifest-file').files[0];
  if (!file) return toast('Select a quorum-signed NetworkManifest v2 JSON file.');
  if (file.size > 2 * 1024 * 1024) return toast('Manifest is larger than 2 MiB.');
  const button = $('#manifest-button');
  button.disabled = true;
  button.textContent = 'Verifying signatures…';
  $('#manifest-result').textContent = '';
  try {
    const result = await api('/api/node/manifest', {
      method: 'POST',
      body: JSON.stringify({ manifestJson: await file.text() })
    });
    $('#manifest-result').textContent = 'Manifest verified and installed. Hash: ' + result.manifestHash + ' · Sequence: ' + result.sequence;
    await refreshAll();
    toast('Approved network manifest installed.');
  } catch (error) {
    $('#manifest-result').textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = 'Verify and install manifest';
  }
});

$('#copy-provider').addEventListener('click', async () => {
  const value = $('#provider-json').textContent;
  if (!value || value.startsWith('No node')) return;
  try { await navigator.clipboard.writeText(value); toast('Public provider record copied.'); }
  catch { toast('Clipboard access was blocked by the browser.'); }
});

$$('[data-view]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
$$('[data-go]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.go)));

$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('#login-error').textContent = '';
  try {
    await api('/api/session', { method: 'POST', body: JSON.stringify({ password: $('#login-password').value }) });
    $('#login-password').value = '';
    showApp();
  } catch (error) {
    $('#login-error').textContent = error.message;
  }
});
$('#logout-button').addEventListener('click', async () => {
  try { await api('/api/session', { method: 'DELETE', body: '{}' }); } catch {}
  showLogin();
});

async function initialize() {
  try {
    const session = await api('/api/session');
    if (session.authenticated) showApp();
    else showLogin();
  } catch (error) {
    showLogin();
    $('#login-error').textContent = error.message;
  }
}
initialize();
