import "./site-shell.js";

const status = document.querySelector("#home-service-state");

async function showDeploymentAvailability() {
  try {
    const response = await fetch("/api/deployment/capabilities", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Deployment status is unavailable.");
    status.textContent = data.provisioningEnabled
      ? "Cloud node creation is enabled."
      : "Provider account checks are available. Automated VM creation is not enabled yet; no server will be created or charged from this page.";
    status.className = "status-box " + (data.provisioningEnabled ? "success" : "warning");
  } catch {
    status.textContent = "Deployment availability could not be checked. No cloud account action has been taken.";
    status.className = "status-box warning";
  }
}

showDeploymentAvailability();
