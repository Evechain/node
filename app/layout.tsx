import "./globals.css";
import { cookies } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import SiteHeader from "./components/site-header";
import SiteFooter from "./components/site-footer";
import AccountAccess from "./components/account-access";
import ThemeProvider from "./components/theme-provider";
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
    const runtimeEnv = env as unknown as { DB: unknown };
    const db = runtimeEnv.DB;
    const available = await accountSchemaReady(db);
    if (!available) return { account: null, available: false };
    const cookieStore = await cookies();
    const token = cookieStore.get("evechain_account_session")?.value;
    return {
      account: await getAccountFromToken(db, token),
      available: true
    };
  } catch {
    return { account: null, available: false };
  }
}

export default async function RootLayout({ children }) {
  const { account, available } = await resolveAccount();
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-white font-sans text-slate-950 antialiased">
        <ThemeProvider>
          {account ? <>
            <a href="#main-content" className="sr-only z-50 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 shadow-xl focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
            <SiteHeader account={account} />
            {children}
            <SiteFooter />
          </> : <AccountAccess serviceAvailable={available} />}
        </ThemeProvider>
      </body>
    </html>
  );
}
