import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const required=[
  "app/layout.jsx",
  "app/page.jsx",
  "app/deploy/page.jsx",
  "app/guide/page.jsx",
  "app/status/page.jsx",
  "app/console/page.jsx",
  "app/components/deploy-wizard.jsx",
  "app/components/service-status.jsx",
  "app/api/deployment/capabilities/route.js",
  "app/api/deployments/route.js",
  "app/api/providers/route.js",
  "app/api/providers/[provider]/inspect/route.js",
  "app/api/live/route.js",
  "public/console.html",
  "public/app.js",
  "public/styles.css",
  "public/evechain-mark.svg"
];

test("Next.js App Router pages, live routes and legacy console assets are present",async()=>{
  for(const file of required) await fs.access(path.join(root,file));
});

test("Cloudflare Worker is configured to run the Next.js OpenNext output",async()=>{
  const config=await fs.readFile(path.join(root,"wrangler.jsonc"),"utf8");
  const pkg=JSON.parse(await fs.readFile(path.join(root,"package.json"),"utf8"));
  assert.match(config,/"main":\s*"\.open-next\/worker\.js"/);
  assert.match(config,/"binding":\s*"DB"/);
  assert.equal(pkg.dependencies.next,"16.5.1");
  assert.equal(pkg.devDependencies["@opennextjs/cloudflare"],"1.20.20");
  assert.equal(pkg.scripts.build,"next build");
  assert.match(pkg.scripts["build:worker"],/opennextjs-cloudflare build/);
});

test("provider endpoint bounds request bodies and never persists provider tokens",async()=>{
  const route=await fs.readFile(path.join(root,"app/api/providers/[provider]/inspect/route.js"),"utf8");
  assert.match(route,/readLimitedJson\(request,8192\)/);
  assert.match(route,/body\.token\.length>4096/);
  assert.match(route,/inspectProvider\(provider,body\.token\)/);
  assert.doesNotMatch(route,/INSERT INTO.*token|UPDATE.*token/i);
});

test("provider portal has a real-time event stream and fail-closed create route",async()=>{
  const live=await fs.readFile(path.join(root,"app/api/live/route.js"),"utf8");
  const create=await fs.readFile(path.join(root,"app/api/deployments/route.js"),"utf8");
  assert.match(live,/text\/event-stream/);
  assert.match(live,/deploymentCapabilities/);
  assert.match(create,/VM_PROVISIONING_NOT_ACCEPTED/);
});
