import { cookies } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import SettingsPanel from "../components/settings-panel";
import { accountSchemaReady, getAccountFromToken } from "../../lib/account-auth.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  let account = null;
  try {
    const { env } = getCloudflareContext();
    const runtimeEnv = env as unknown as { DB: unknown };
    const db = runtimeEnv.DB;
    if (await accountSchemaReady(db)) {
      const cookieStore = await cookies();
      const token = cookieStore.get("evechain_account_session")?.value;
      account = await getAccountFromToken(db, token);
    }
  } catch {
    account = null;
  }
  return <SettingsPanel account={account} />;
}
