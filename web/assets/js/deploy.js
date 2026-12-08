import { providerCard } from "../../components/provider-card.js";
import "../../assets/js/site-shell.js";

const $ = selector => document.querySelector(selector);
const providerGrid = $("#provider-grid");
const connectPanel = $("#connect-panel");
const resultPanel = $("#account-result");
let capabilities = null;
let selectedProvider = null;

function setMessage(target, message, tone = "") {
  target.textContent = message;
  target.className = "status-box" + (tone ? " " + tone : "");
}
function addDataRow(parent, left, right) {
  const row = document.createElement("div");
  row.className = "data-list-item";
  const a = document.createElement("span");
  const b = document.createElement("span");
  a.textContent = left;
  b.textContent = right;
  row.append(a, b);
  parent.append(row);
}
function showAccountResult(result) {
  resultPanel.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = result.name + " account verified";
  const intro = document.createElement("p");
  intro.className = "panel-intro";
  intro.textContent = "Evechain successfully checked this account and loaded its current machine catalogue. Your token was used for this request only and has not been saved.";
  resultPanel.append(heading, intro);

  const stats = document.createElement("div");
  stats.className = "result-grid";
  const regionStat = document.createElement("div");
  regionStat.className = "result-stat";
  regionStat.innerHTML = "<small>AVAILABLE REGIONS</small><strong></strong>";
  regionStat.querySelector("strong").textContent = String((result.regions || []).length);
  const planStat = document.createElement("div");
  planStat.className = "result-stat";
  planStat.innerHTML = "<small>SERVER PLANS</small><strong></strong>";
  planStat.querySelector("strong").textContent = String((result.plans || []).length);
  stats.append(regionStat, planStat);
  resultPanel.append(stats);

  const regionTitle = document.createElement("h4");
  regionTitle.textContent = "Regions";
  resultPanel.append(regionTitle);
  const regions = document.createElement("div");
  regions.className = "data-list";
  (result.regions || []).slice(0, 30).forEach(item => addDataRow(regions, item.name, item.id));
  if (!result.regions?.length) addDataRow(regions, "No available regions returned", "");
  resultPanel.append(regions);

  const planTitle = document.createElement("h4");
  planTitle.textContent = "Machine options";
  resultPanel.append(planTitle);
  const plans = document.createElement("div");
  plans.className = "data-list";
  (result.plans || []).slice(0, 50).forEach(item => {
    const ram = item.memoryMb ? Math.round(item.memoryMb / 1024) + " GB RAM" : item.memoryGb ? item.memoryGb + " GB RAM" : "RAM not listed";
    const price = item.priceMonthly ? " · " + item.priceMonthly + "/month" : "";
    addDataRow(plans, item.name, (item.vcpus ?? "—") + " vCPU · " + ram + price);
  });
  if (!result.plans?.length) addDataRow(plans, "No available machine plans returned", "");
  resultPanel.append(plans);

  const gate = document.createElement("div");
  gate.className = "status-box warning";
  gate.textContent = capabilities?.betaBootstrapReady
    ? "Account verification is active. Actual VM creation is not enabled in this service yet; no server has been created and no provider charge has been made."
    : "Account verification is active, but server creation is locked until the canonical shared Beta network package and its pinned Core and Node Agent releases are published and verified. No server has been created and no provider charge has been made.";
  resultPanel.append(gate);
  resultPanel.classList.remove("hidden");
}

async function load() {
  setMessage($("#deployment-state"), "Checking the deployment service…");
  try {
    const response = await fetch("/api/deployment/capabilities", { cache: "no-store" });
    capabilities = await response.json();
    if (!response.ok) throw new Error(capabilities.error || "Deployment status could not be loaded.");
    providerGrid.replaceChildren();
    (capabilities.providers || []).forEach(provider => {
      providerGrid.append(providerCard(provider, selected => {
        selectedProvider = selected;
        $("#provider-name").textContent = selected.name;
        $("#provider-token").value = "";
        $("#provider-error").textContent = "";
        resultPanel.classList.add("hidden");
        connectPanel.classList.remove("hidden");
        $("#provider-token").focus();
      }));
    });
    const ready = capabilities.ready === true && capabilities.provisioningEnabled === true;
    setMessage($("#deployment-state"),
      ready
        ? "The deployment controller reports that provisioning is available. Review provider charges before creating a server."
        : (capabilities.reason || "Provider account checks are available. Actual server creation is currently locked; this page will never create a billable server until the verified Beta launch package is available."),
      ready ? "success" : "warning");
  } catch (error) {
    providerGrid.replaceChildren();
    setMessage($("#deployment-state"), error.message + " No provider credentials have been requested.", "warning");
  }
}

$("#provider-back").addEventListener("click", () => {
  connectPanel.classList.add("hidden");
  selectedProvider = null;
});
$("#provider-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!selectedProvider) return;
  const button = $("#provider-submit");
  const token = $("#provider-token").value.trim();
  $("#provider-error").textContent = "";
  resultPanel.classList.add("hidden");
  button.disabled = true;
  button.textContent = "Checking account…";
  try {
    const response = await fetch("/api/providers/" + encodeURIComponent(selectedProvider.id) + "/inspect", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store"
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The provider account could not be verified.");
    showAccountResult(result);
    $("#provider-token").value = "";
  } catch (error) {
    $("#provider-error").textContent = error.message;
    $("#provider-token").value = "";
  } finally {
    button.disabled = false;
    button.textContent = "Verify account";
  }
});
load();
