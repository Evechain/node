import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");

test("the public website is built from independent Next.js TSX routes",async()=>{
  const routes=["app/page.tsx","app/deploy/page.tsx","app/guide/page.tsx","app/status/page.tsx","app/console/page.tsx"];
  for(const route of routes) await fs.access(path.join(root,route));
  const tree=await fs.readdir(path.join(root,"app"));
  assert.ok(tree.includes("layout.tsx"));
  assert.ok(tree.includes("globals.css"));
});

test("all site navigation targets resolve to a Next.js route",async()=>{
  const routeFolders=["app","app/deploy","app/guide","app/status","app/console"];
  for(const folder of routeFolders) await fs.access(path.join(root,folder,"page.tsx"));
  const header=await fs.readFile(path.join(root,"app/components/site-header.tsx"),"utf8");
  for(const href of ['href: "/"','href: "/deploy"','href: "/guide"','href: "/status"','href: "/console"'])
    assert.ok(header.includes(href),`navigation must include ${href}`);
});

test("the retired static HTML website and public console files are absent",async()=>{
  await assert.rejects(fs.access(path.join(root,"web")));
  for(const file of ["public/console.html","public/app.js","public/styles.css"])
    await assert.rejects(fs.access(path.join(root,file)));
  const publicAssets=await fs.readdir(path.join(root,"public"));
  assert.ok(publicAssets.includes("evechain-mark.svg"));
});

test("operator controls are mounted through the React console and keep their Node Agent controller",async()=>{
  const page=await fs.readFile(path.join(root,"app/console/page.tsx"),"utf8");
  const component=await fs.readFile(path.join(root,"app/console/operator-console.tsx"),"utf8");
  const markup=await fs.readFile(path.join(root,"app/console/operator-console-markup.tsx"),"utf8");
  const controller=await fs.readFile(path.join(root,"app/console/operator-controller.js"),"utf8");
  assert.match(page,/OperatorConsole/);
  assert.match(component,/operator-controller/);
  assert.match(markup,/id="create-form"/);
  assert.match(markup,/id="login-form"/);
  assert.match(controller,/api\('\/api\/session'/);
  assert.match(controller,/initialize\(\)/);
});

test("every public page is protected by the Evechain account session",async()=>{
  const layout=await fs.readFile(path.join(root,"app/layout.tsx"),"utf8");
  const access=await fs.readFile(path.join(root,"app/components/account-access.tsx"),"utf8");
  const header=await fs.readFile(path.join(root,"app/components/site-header.tsx"),"utf8");
  assert.match(layout,/getAccountFromToken/);
  assert.match(layout,/AccountAccess/);
  assert.match(access,/api\/account\/login/);
  assert.match(access,/api\/account\/register/);
  assert.match(access,/useState<Method>\("email"\)/);
  assert.match(access,/Use Telegram instead \(optional\)/);
  assert.match(access,/You can create an account without Telegram/);
  assert.match(access,/api\/account\/verify\/phone/);
  assert.match(access,/api\/account\/verify\/complete/);
  assert.match(header,/api\/account\/session/);
});
