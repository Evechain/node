import { randomBytes } from "node:crypto";
import { NodeManager } from "../lib/node-manager.mjs";

const publicHost = String(process.env.EVECHAIN_NODE_PUBLIC_HOST || "").trim();
const publicApiUrl = String(process.env.EVECHAIN_NODE_PUBLIC_API_URL || "").trim();
const deploymentId = String(process.env.EVECHAIN_DEPLOYMENT_ID || "").trim();
const dataDir = process.env.EVECHAIN_NODE_DATA_DIR || "/var/lib/evechain-node-console";

if (!publicHost || !publicApiUrl || !deploymentId) {
  throw new Error("Public node host, public HTTPS API URL and deployment ID are required.");
}
if (!/^https:\/\//.test(publicApiUrl)) {
  throw new Error("The node RPC endpoint must use HTTPS.");
}

const manager = new NodeManager({ dataDir });
await manager.initialize();
if (manager.state) {
  const status = await manager.getStatus();
  if (!status.running) await manager.start();
  process.stdout.write(JSON.stringify({ alreadyProvisioned: true, ...await manager.getStatus() }) + "\n");
  process.exit(0);
}

const operatorId = "evechain-" + deploymentId.replace(/-/g, "").slice(0, 24);
const passphrase = randomBytes(32).toString("base64url");
const result = await manager.create({
  operatorId,
  nodeName: "Evechain Beta Full Node " + deploymentId.slice(0, 8),
  publicHost,
  publicApiUrl,
  p2pPort: Number(process.env.EVECHAIN_NODE_P2P_PORT || 9000),
  apiPort: Number(process.env.EVECHAIN_NODE_API_PORT || 8080),
  passphrase
});

if (!result.provisioned || !result.running || result.signer !== false) {
  throw new Error("Core did not start a verified non-signing Beta full node.");
}

process.stdout.write(JSON.stringify({
  provisioned: result.provisioned,
  running: result.running,
  signer: result.signer,
  networkId: result.networkId,
  nodeId: result.nodeId,
  peerId: result.peerId,
  publicApiUrl: result.publicApiUrl
}) + "\n");
