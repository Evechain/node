"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Activity, ArrowRight, Check, Download, Laptop, LogOut, Moon, Monitor,
  RotateCcw, ShieldCheck, Smartphone, Sun, UserRound, Zap
} from "lucide-react";
import { useThemePreferences, type Appearance, type MotionPreference } from "./theme-provider";

type AccountSummary = {
  displayName?: string | null;
  email?: string | null;
  phoneE164?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  createdAt?: number | string | null;
} | null;

const appearanceOptions: { value: Appearance; label: string; detail: string; icon: typeof Monitor }[] = [
  { value: "system", label: "Device", detail: "Follow your phone or computer", icon: Smartphone },
  { value: "light", label: "Light", detail: "Always use the light interface", icon: Sun },
  { value: "dark", label: "Dark", detail: "Always use the dark interface", icon: Moon }
];

function formatDate(value?: number | string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function Verification({ verified }: { verified: boolean }) {
  return <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold " + (verified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>
    <span className={"size-1.5 rounded-full " + (verified ? "bg-emerald-500" : "bg-amber-500")} />
    {verified ? "Verified" : "Not verified"}
  </span>;
}

export default function SettingsPanel({ account }: { account: AccountSummary }) {
  const router = useRouter();
  const { preferences, updatePreferences } = useThemePreferences();
  const [signingOut, setSigningOut] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");

  async function signOutThisDevice() {
    setSigningOut(true);
    setMessage("");
    try {
      const response = await fetch("/api/account/session", {
        method: "DELETE",
        headers: { accept: "application/json" },
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not sign out.");
      router.replace("/");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setSigningOut(false);
    }
  }

  async function exportAccountSummary() {
    setExporting(true);
    setMessage("");
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        product: "Evechain Node Services",
        account: {
          displayName: account?.displayName || null,
          email: account?.email || null,
          emailVerified: Boolean(account?.emailVerified),
          phoneE164: account?.phoneE164 || null,
          phoneVerified: Boolean(account?.phoneVerified),
          createdAt: account?.createdAt || null
        },
        note: "This export contains the account summary exposed to this browser. It does not include passwords, session tokens or provider credentials."
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "evechain-account-summary.json";
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage("Your account summary has been exported.");
    } catch {
      setMessage("The account summary could not be exported on this device.");
    } finally {
      setExporting(false);
    }
  }

  function resetPreferences() {
    updatePreferences({ appearance: "system", density: "comfortable", motion: "system" });
    setMessage("Interface preferences reset to your device defaults.");
  }

  const memberSince = formatDate(account?.createdAt);
  const email = account?.email || "No email address attached";
  const phone = account?.phoneE164 || "No phone number attached";

  return (
    <main id="main-content" className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-8 sm:px-8 lg:px-12 lg:pt-12">
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-slate-200 pb-7 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Your workspace</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Control how Evechain Node Services looks and review the account and security information attached to this session.</p>
        </div>
        <Link href="/" className="inline-flex min-h-10 w-fit items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-800">Back to overview <ArrowRight size={15}/></Link>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-9">
          <section aria-labelledby="appearance-title">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-700"><Monitor size={18}/></span>
              <div><h2 id="appearance-title" className="text-base font-semibold text-slate-950">Appearance</h2><p className="mt-0.5 text-xs text-slate-500">Choose how the interface is displayed.</p></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {appearanceOptions.map(option => {
                const Icon = option.icon;
                const selected = preferences.appearance === option.value;
                return <button key={option.value} type="button" aria-pressed={selected} onClick={() => updatePreferences({ appearance: option.value })}
                  className={"flex min-h-[106px] items-start gap-3 rounded-2xl border p-4 text-left transition " + (selected ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600" : "border-slate-200 bg-white hover:border-slate-300")}>
                  <Icon size={18} className={selected ? "text-blue-700" : "text-slate-500"}/>
                  <span className="min-w-0 flex-1"><strong className="block text-sm text-slate-900">{option.label}</strong><span className="mt-1 block text-xs leading-5 text-slate-500">{option.detail}</span></span>
                  {selected && <Check size={16} className="shrink-0 text-blue-700"/>}
                </button>;
              })}
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">Device mode listens for your operating system’s appearance changes and switches automatically. Your selection is saved in this browser and synced across open Evechain tabs.</p>
          </section>

          <section className="border-t border-slate-200 pt-7" aria-labelledby="layout-title">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><Laptop size={18}/></span>
              <div><h2 id="layout-title" className="text-base font-semibold text-slate-950">Layout and motion</h2><p className="mt-0.5 text-xs text-slate-500">Adjust spacing and animation for your device.</p></div>
            </div>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                <div><p className="text-sm font-semibold text-slate-900">Content density</p><p className="mt-1 text-xs text-slate-500">Compact mode reduces vertical spacing on smaller screens.</p></div>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-64">
                  {(["comfortable", "compact"] as const).map(value => <button key={value} type="button" aria-pressed={preferences.density === value} onClick={() => updatePreferences({ density: value })}
                    className={"min-h-9 rounded-lg px-3 text-xs font-semibold capitalize " + (preferences.density === value ? "bg-white text-slate-950 shadow-sm" : "text-slate-500")}>{value}</button>)}
                </div>
              </div>
              <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                <div><p className="text-sm font-semibold text-slate-900">Reduce motion</p><p className="mt-1 text-xs text-slate-500">Use less animation and keep transitions minimal.</p></div>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-64">
                  {([{value:"system",label:"Device default"},{value:"reduce",label:"Reduce"}] as {value:MotionPreference;label:string}[]).map(option => <button key={option.value} type="button" aria-pressed={preferences.motion === option.value} onClick={() => updatePreferences({ motion: option.value })}
                    className={"min-h-9 rounded-lg px-3 text-xs font-semibold " + (preferences.motion === option.value ? "bg-white text-slate-950 shadow-sm" : "text-slate-500")}>{option.label}</button>)}
                </div>
              </div>
            </div>
            <button type="button" onClick={resetPreferences} className="mt-4 inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-950"><RotateCcw size={14}/> Reset interface preferences</button>
          </section>

          <section className="border-t border-slate-200 pt-7" aria-labelledby="account-title">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><UserRound size={18}/></span>
              <div><h2 id="account-title" className="text-base font-semibold text-slate-950">Account information</h2><p className="mt-0.5 text-xs text-slate-500">The identity currently signed in to Evechain.</p></div>
            </div>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs font-medium text-slate-500">Display name</span><span className="break-words text-sm font-semibold text-slate-900 sm:text-right">{account?.displayName || "Not available"}</span></div>
              <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs font-medium text-slate-500">Email address</span><span className="flex flex-wrap items-center gap-2 text-sm text-slate-900 sm:justify-end"><span className="break-all">{email}</span><Verification verified={Boolean(account?.emailVerified)}/></span></div>
              <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs font-medium text-slate-500">Phone number</span><span className="flex flex-wrap items-center gap-2 text-sm text-slate-900 sm:justify-end"><span className="break-all">{phone}</span><Verification verified={Boolean(account?.phoneVerified)}/></span></div>
              <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs font-medium text-slate-500">Member since</span><span className="text-sm text-slate-900 sm:text-right">{memberSince}</span></div>
            </div>
            <div className="mt-4 rounded-xl border border-slate-200 p-4"><div className="flex items-start gap-3"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-emerald-700"/><p className="text-xs leading-5 text-slate-600">Passwords and session tokens are not exposed in this screen. Provider API credentials are not part of your Evechain account profile.</p></div></div>
          </section>

          <section className="border-t border-slate-200 pt-7" aria-labelledby="data-title">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><Download size={18}/></span>
              <div><h2 id="data-title" className="text-base font-semibold text-slate-950">Your data</h2><p className="mt-0.5 text-xs text-slate-500">Download the account summary currently visible to this portal.</p></div>
            </div>
            <button type="button" onClick={exportAccountSummary} disabled={exporting} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"><Download size={15}/>{exporting ? "Preparing export…" : "Export account summary"}</button>
          </section>

          {message && <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-700" role="status">{message}</p>}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-28">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2"><ShieldCheck size={17} className="text-emerald-700"/><h2 className="text-sm font-semibold text-slate-950">Session security</h2></div>
            <p className="mt-3 text-xs leading-6 text-slate-600">This device is using your Evechain account session. Signing out clears this browser’s session cookie.</p>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4"><span className="text-xs text-slate-500">Session lifetime</span><span className="text-xs font-semibold text-slate-900">Up to 7 days</span></div>
            <button type="button" onClick={signOutThisDevice} disabled={signingOut} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-200 px-4 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60"><LogOut size={15}/>{signingOut ? "Signing out…" : "Sign out on this device"}</button>
          </section>
          <section className="rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center gap-2"><Zap size={17} className="text-blue-700"/><h2 className="text-sm font-semibold text-slate-950">Quick access</h2></div>
            <div className="mt-3 divide-y divide-slate-100">
              {[["/deploy","Cloud providers"],["/console","Operator console"],["/status","Network status"],["/guide","Setup guide"],["/search","Search Evechain"]].map(([href,label])=><Link key={href} href={href} className="flex min-h-11 items-center justify-between gap-3 text-xs font-medium text-slate-600 transition hover:text-blue-700"><span>{label}</span><ArrowRight size={14}/></Link>)}
            </div>
          </section>
          <p className="px-1 text-[11px] leading-5 text-slate-500">Preferences are stored in this browser. Account profile changes and cross-device preference sync are not available in this version.</p>
        </aside>
      </div>
    </main>
  );
}
