import "../js/site-shell.js";

const $ = selector => document.querySelector(selector);
function row(label, value, tone = "wait") {
  const item = document.createElement("div");
  item.className = "service-row";
  const name = document.createElement("span");
  const state = document.createElement("strong");
  name.textContent = label;
  state.className = "service-state " + tone;
  state.textContent = value;
  item.append(name, state);
  return item;
}
async function loadStatus() {
  const target = $("#service-status");
  target.replaceChildren();
  try {
    const response = await fetch("/api/deployment/capabilities", { cache: "no-store" });
    const data = await response.json();
    target.append(
      row("Deployment API", response.ok ? "Reachable" : "Unavailable", response.ok ? "ok" : "wait"),
      row("Deployment database", data.databaseReady ? "Connected" : "Not configured", data.databaseReady ? "ok" : "wait"),
      row("Canonical Beta package", data.betaBootstrapReady ? "Configured" : "Awaiting launch ceremony", data.betaBootstrapReady ? "ok" : "wait"),
      row("VM provisioning", data.provisioningEnabled ? "Enabled" : "Not enabled", data.provisioningEnabled ? "ok" : "wait")
    );
    const providers = document.createElement("div");
    providers.className = "status-box";
    providers.textContent = "Provider account checks: " + ((data.providers || []).filter(p => p.enabled).map(p => p.name).join(", ") || "None");
    target.append(providers);
    $("#status-updated").textContent = "Checked " + new Date().toLocaleString();
  } catch (error) {
    target.append(row("Deployment API", "Unavailable", "wait"));
    const message = document.createElement("p");
    message.className = "status-box warning";
    message.textContent = error.message;
    target.append(message);
  }
}
$("#status-refresh").addEventListener("click", loadStatus);
loadStatus();
