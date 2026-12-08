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
  description: "Manage Evechain node infrastructure, cloud providers, deployment readiness and network operations from one workspace.",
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
            <a href="#main-content" className="sr-only z-[100] rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 shadow-xl focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
            <SiteHeader account={account} />
            <div className="app-main-content">
              {children}
              <SiteFooter />
            </div>
          </> : !available ? <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-12 text-slate-950">
            <section className="w-full max-w-md border-y border-slate-200 py-9">
              <div className="mb-7 flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" alt="" className="size-6 brightness-0 invert"/></span>
                <strong className="text-xs font-extrabold tracking-[.17em]">EVECHAIN</strong>
              </div>
              <p className="text-[10px] font-bold uppercase tracking-[.16em] text-amber-700">Session check unavailable</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight">Your workspace is temporarily unreachable.</h1>
              <p className="mt-3 text-sm leading-6 text-slate-600">Evechain could not check your account session with its database. This does not sign you out or disconnect your saved provider accounts. Your browser session has been left untouched.</p>
              <a href="/" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-slate-950 px-4 text-sm font-semibold text-white">Try again</a>
            </section>
          </main> : <AccountAccess serviceAvailable={true} />}
        </ThemeProvider>
      </body>
    </html>
  );
}
