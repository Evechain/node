import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const required=[
 "app/layout.tsx","app/globals.css","app/page.tsx","app/deploy/page.tsx","app/guide/page.tsx","app/status/page.tsx",
 "app/console/page.tsx","app/console/operator-console.tsx","app/console/operator-console-markup.tsx",
 "app/components/site-header.tsx","app/components/site-footer.tsx","app/components/account-access.tsx",
 "app/components/provider-logo.tsx","app/components/deploy-wizard.tsx","app/components/service-status.tsx",
 "app/components/ui/button.tsx","app/components/ui/badge.tsx",
 "app/api/account/register/route.js","app/api/account/login/route.js","app/api/account/session/route.js",
 "app/api/deployment/capabilities/route.js","app/api/deployments/route.js","app/api/providers/route.js",
 "app/api/providers/[provider]/inspect/route.js","app/api/live/route.js",
 "lib/account-auth.mjs","migrations/0002_accounts.sql","public/evechain-mark.svg","tsconfig.json"
];

test("Next.js TSX app, account gate, API handlers and preserved Node Agent console are present",async()=>{
 for(const file of required) await fs.access(path.join(root,file));
 await assert.rejects(fs.access(path.join(root,"web")));
 await assert.rejects(fs.access(path.join(root,"public/console.html")));
 await assert.rejects(fs.access(path.join(root,"public/app.js")));
 await assert.rejects(fs.access(path.join(root,"public/styles.css")));
});

test("React frontend uses Tailwind, local variable fonts and real provider brand logos",async()=>{
 const config=await fs.readFile(path.join(root,"postcss.config.mjs"),"utf8");
 const css=await fs.readFile(path.join(root,"app/globals.css"),"utf8");
 const pkg=JSON.parse(await fs.readFile(path.join(root,"package.json"),"utf8"));
 const logos=await fs.readFile(path.join(root,"app/components/provider-logo.tsx"),"utf8");
 assert.match(config,/@tailwindcss\/postcss/);
 assert.match(css,/@import "tailwindcss"/);
 assert.match(css,/@fontsource-variable\/inter/);
 assert.match(css,/@fontsource-variable\/dm-sans/);
 assert.equal(pkg.devDependencies.tailwindcss,"4.3.5");
 assert.ok(pkg.dependencies["@icons-pack/react-simple-icons"]);
 assert.ok(pkg.dependencies["@fontsource-variable/inter"]);
 assert.ok(pkg.devDependencies.typescript);
 assert.match(logos,/SiDigitalocean/);
 assert.match(logos,/SiHetzner/);
 assert.match(logos,/SiVultr/);
});

test("Cloudflare Worker uses OpenNext and keeps preview database isolated",async()=>{
 const config=await fs.readFile(path.join(root,"wrangler.jsonc"),"utf8");
 const pkg=JSON.parse(await fs.readFile(path.join(root,"package.json"),"utf8"));
 assert.match(config,/"main":\s*"\.open-next\/worker\.js"/);
 assert.match(config,/"binding":\s*"DB"/);
 assert.match(config,/"evechain-node-deployments-preview"/);
 assert.equal(pkg.dependencies.next,"16.5.1");
 assert.equal(pkg.devDependencies["@opennextjs/cloudflare"],"1.20.20");
 assert.equal(pkg.scripts.build,"next build");
 assert.match(pkg.scripts["build:worker"],/opennextjs-cloudflare build/);
});

test("Evechain account authentication hashes passwords and stores only session token hashes",async()=>{
 const auth=await fs.readFile(path.join(root,"lib/account-auth.mjs"),"utf8");
 const schema=await fs.readFile(path.join(root,"migrations/0002_accounts.sql"),"utf8");
 assert.match(auth,/PBKDF2/);
 assert.match(auth,/const PASSWORD_ITERATIONS = 100_000;/);
 assert.match(auth,/HttpOnly; SameSite=Strict/);
 assert.match(auth,/token_hash/);
 assert.match(schema,/CREATE TABLE IF NOT EXISTS evechain_accounts/);
 assert.match(schema,/CREATE TABLE IF NOT EXISTS evechain_account_sessions/);
});

test("all protected portal APIs re-check the server account session",async()=>{
 const paths=[
 "app/api/deployment/capabilities/route.js","app/api/deployments/route.js",
 "app/api/providers/route.js","app/api/providers/[provider]/inspect/route.js","app/api/live/route.js"
 ];
 for(const file of paths){
  const route=await fs.readFile(path.join(root,file),"utf8");
  assert.match(route,/getAccountFromRequest/);
 }
});

test("provider-token input is size-limited and provider tokens are not persisted",async()=>{
 const route=await fs.readFile(path.join(root,"app/api/providers/[provider]/inspect/route.js"),"utf8");
 assert.match(route,/readLimitedJson\(request,8192\)/);
 assert.match(route,/body\.token\.length>4096/);
 assert.match(route,/inspectProvider\(provider,body\.token\)/);
 assert.doesNotMatch(route,/INSERT INTO.*token|UPDATE.*token/i);
});

test("live readiness remains event-driven and VM provisioning remains fail-closed",async()=>{
 const live=await fs.readFile(path.join(root,"app/api/live/route.js"),"utf8");
 const create=await fs.readFile(path.join(root,"app/api/deployments/route.js"),"utf8");
 assert.match(live,/text\/event-stream/);
 assert.match(live,/deploymentCapabilities/);
 assert.match(create,/VM_PROVISIONING_NOT_ACCEPTED/);
});
