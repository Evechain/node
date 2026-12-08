import "./globals.css";
import { cookies } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import SiteHeader from "./components/site-header";
import SiteFooter from "./components/site-footer";
import AccountAccess from "./components/account-access";
import { accountSchemaReady, getAccountFromToken } from "../lib/account-auth.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = {
  metadataBase: new URL("https://node.evechain.org"),
  title: { default: "Evechain Node Services", template: "%s | Evechain Node" },
  description: "Join the Evechain network with cloud infrastructure you control. Explore provider options, deployment readiness and node operations.",
  icons: { icon: "/evechain-mark.svg" }
};

async function resolveAccount() {
  try {
    const { env } = getCloudflareContext();
    const runtimeEnv = env as unknown as {
      DB: unknown;
      EMAIL?: { send?: unknown };
      ACCOUNT_EMAIL_VERIFICATION_ENABLED?: string;
    };
    const db = runtimeEnv.DB;
    const available = await accountSchemaReady(db);
    const emailVerificationAvailable =
      available &&
      runtimeEnv.ACCOUNT_EMAIL_VERIFICATION_ENABLED === "true" &&
      typeof runtimeEnv.EMAIL?.send === "function";
    if (!available) return { account: null, available: false, emailVerificationAvailable: false };
    const cookieStore = await cookies();
    const token = cookieStore.get("evechain_account_session")?.value;
    return {
      account: await getAccountFromToken(db, token),
      available: true,
      emailVerificationAvailable
    };
  } catch {
    return { account: null, available: false, emailVerificationAvailable: false };
  }
}

export default async function RootLayout({ children }) {
  const { account, available, emailVerificationAvailable } = await resolveAccount();
  return (
    <html lang="en">
      <body className="min-h-screen bg-white font-sans text-slate-950 antialiased">
        {account ? <>
          <a href="#main-content" className="sr-only z-50 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 shadow-xl focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
          <SiteHeader account={account} />
          {children}
          <SiteFooter />
        </> : <AccountAccess serviceAvailable={available} emailVerificationAvailable={emailVerificationAvailable} />}
      </body>
    </html>
  );
}
