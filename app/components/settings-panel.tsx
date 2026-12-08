"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent } from "react";
import {
  ArrowRight, Check, Download, Laptop, LogOut, Moon, Monitor,
  RotateCcw, ShieldCheck, Smartphone, Sun, UserRound, Zap,
  LockKeyhole, Palette, Database, CircleUserRound, Shield, SlidersHorizontal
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

type SettingsTab = "profile" | "security" | "display" | "privacy";

const tabs: { id: SettingsTab; label: string; description: string; icon: typeof UserRound }[] = [
  { id: "profile", label: "Profile", description: "Your Evechain account details", icon: CircleUserRound },
  { id: "security", label: "Sign-in & Security", description: "Identity verification and session protection", icon: Shield },
  { id: "display", label: "Display & Layout", description: "Appearance, density and motion", icon: Palette },
  { id: "privacy", label: "Data & Privacy", description: "Your account information and data controls", icon: Database }
];

const appearanceOptions: { value: Appearance; label: string; detail: string; icon: typeof Monitor }[] = [
  { value: "system", label: "Device", detail: "Follow your phone or computer", icon: Smartphone },
  { value: "light", label: "Light", detail: "Always use the light interface", icon: Sun },
  { value: "dark", label: "Dark", detail: "Always use the dark interface", icon: Moon }
];

function formatDate(value?: number | string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(date);
}

function Verification({ verified }: { verified: boolean }) {
  return <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold " + (verified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>
    <span className={"size-1.5 rounded-full " + (verified ? "bg-emerald-500" : "bg-amber-500")} />
    {verified ? "Verified" : "Not verified"}
  </span>;
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
    <span className="text-xs font-medium text-slate-500">{label}</span>
    <div className="min-w-0 text-sm text-slate-900 sm:text-right">{children}</div>
  </div>;
}

export default function SettingsPanel({ account }: { account: AccountSummary }) {
  const router = useRouter();
  const { preferences, updatePreferences } = useThemePreferences();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [signingOut, setSigningOut] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"success" | "error">("success");

  function showMessage(value: string, tone: "success" | "error" = "success") {
    setMessage(value);
    setMessageTone(tone);
  }

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = tabs.findIndex(tab => tab.id === activeTab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    const next = tabs[nextIndex].id;
    setActiveTab(next);
    document.getElementById("settings-tab-" + next)?.focus();
  }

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
      showMessage(error instanceof Error ? error.message : "Could not sign out.", "error");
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
      showMessage("Your account summary has been exported.");
    } catch {
      showMessage("The account summary could not be exported on this device.", "error");
    } finally {
      setExporting(false);
    }
  }

  function resetPreferences() {
    updatePreferences({ appearance: "system", density: "comfortable", motion: "system" });
    showMessage("Interface preferences reset to your device defaults.");
  }

  const memberSince = formatDate(account?.createdAt);
  const email = account?.email || "No email address attached";
  const phone = account?.phoneE164 || "No phone number attached";
  const selectedTab = tabs.find(tab => tab.id === activeTab)!;
  const SelectedIcon = selectedTab.icon;

  return (
    <main id="main-content" className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-8 sm:px-7 lg:px-10 lg:pt-11">
      <header className="mb-7 flex flex-col justify-between gap-4 border-b border-slate-200 pb-7 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Workspace preferences</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Manage your profile, sign-in security, appearance and personal data.</p>
        </div>
        <Link href="/dashboard" className="inline-flex min-h-10 w-fit items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-800">Back to dashboard <ArrowRight size={15}/></Link>
      </header>

      <div className="mb-7 border-b border-slate-200">
        <div role="tablist" aria-label="Settings sections" onKeyDown={moveTab} className="-mb-px flex gap-1 overflow-x-auto">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return <button
              key={tab.id}
              id={"settings-tab-" + tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={"settings-panel-" + tab.id}
              tabIndex={selected ? 0 : -1}
              onClick={() => { setActiveTab(tab.id); setMessage(""); }}
              className={"inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-3 text-xs font-semibold transition sm:px-4 " + (selected ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800")}
            >
              <Icon size={15}/>
              <span>{tab.label}</span>
            </button>;
          })}
        </div>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <section id={"settings-panel-" + activeTab} role="tabpanel" aria-labelledby={"settings-tab-" + activeTab} tabIndex={0} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="mb-6 flex items-center gap-3 border-b border-slate-100 pb-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><SelectedIcon size={18}/></span>
              <div>
                <h2 className="text-base font-semibold text-slate-950">{selectedTab.label}</h2>
                <p className="mt-1 text-xs text-slate-500">{selectedTab.description}</p>
              </div>
            </div>

            {activeTab === "profile" ? <div>
              <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
                <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-slate-950 text-xl font-bold text-white">{(account?.displayName || account?.email || "E").trim().charAt(0).toUpperCase()}</span>
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold tracking-tight text-slate-950">{account?.displayName || "Evechain member"}</h3>
                  <p className="mt-1 break-all text-xs text-slate-500">{email}</p>
                  <p className="mt-2 text-[10px] font-medium text-slate-400">Evechain account</p>
                </div>
              </div>
              <div className="divide-y divide-slate-200 border-y border-slate-200">
                <DetailRow label="Display name"><span className="break-words font-semibold">{account?.displayName || "Not provided"}</span></DetailRow>
                <DetailRow label="Email address"><span className="break-all">{email}</span></DetailRow>
                <DetailRow label="Phone number"><span className="break-all">{phone}</span></DetailRow>
                <DetailRow label="Member since"><span>{memberSince}</span></DetailRow>
              </div>
              <div className="mt-5 flex items-start gap-3 rounded-xl bg-slate-50 p-4">
                <UserRound size={17} className="mt-0.5 shrink-0 text-slate-500"/>
                <p className="text-xs leading-6 text-slate-600">Your account details are shown here. Profile editing is not enabled yet, so this page will not display controls that cannot currently save changes.</p>
              </div>
            </div> : null}

            {activeTab === "security" ? <div className="space-y-6">
              <section>
                <h3 className="text-sm font-semibold text-slate-900">Sign-in methods</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">Your Evechain account can be accessed using the sign-in methods currently available on the account page.</p>
                <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
                  <div className="flex items-center gap-3 py-4">
                    <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-600"><LockKeyhole size={16}/></span>
                    <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-slate-900">Email and password</p><p className="mt-1 break-all text-[11px] text-slate-500">{email}</p></div>
                    <span className="text-[10px] font-semibold text-emerald-700">Available</span>
                  </div>
                  <div className="flex items-center gap-3 py-4">
                    <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-600"><ShieldCheck size={16}/></span>
                    <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-slate-900">Email verification</p><p className="mt-1 text-[11px] text-slate-500">Confirms access to your email address.</p></div>
                    <Verification verified={Boolean(account?.emailVerified)}/>
                  </div>
                  <div className="flex items-center gap-3 py-4">
                    <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-600"><Smartphone size={16}/></span>
                    <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-slate-900">Phone verification</p><p className="mt-1 text-[11px] text-slate-500">{phone}</p></div>
                    <Verification verified={Boolean(account?.phoneVerified)}/>
                  </div>
                </div>
              </section>
              <section className="border-t border-slate-200 pt-5">
                <div className="flex items-center gap-2"><ShieldCheck size={17} className="text-emerald-700"/><h3 className="text-sm font-semibold text-slate-900">Current session</h3></div>
                <p className="mt-2 text-xs leading-6 text-slate-600">This browser is signed in to your Evechain account. Session cookies are protected and are not displayed here.</p>
                <div className="mt-4 flex flex-col justify-between gap-2 border-y border-slate-200 py-4 sm:flex-row sm:items-center"><span className="text-xs text-slate-500">Session duration</span><span className="text-xs font-semibold text-slate-900">Up to 7 days</span></div>
                <button type="button" onClick={signOutThisDevice} disabled={signingOut} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-200 px-4 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60"><LogOut size={15}/>{signingOut ? "Signing out…" : "Sign out on this device"}</button>
              </section>
              <div className="rounded-xl bg-blue-50/70 p-4"><p className="text-xs leading-6 text-slate-700">For safety, password changes and account recovery are handled through supported account flows. No password, recovery secret or provider credential is exposed in Settings.</p></div>
            </div> : null}

            {activeTab === "display" ? <div className="space-y-7">
              <section>
                <h3 className="text-sm font-semibold text-slate-900">Appearance</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">Choose how Evechain looks on this device.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {appearanceOptions.map(option => {
                    const Icon = option.icon;
                    const selected = preferences.appearance === option.value;
                    return <button key={option.value} type="button" aria-pressed={selected} onClick={() => updatePreferences({ appearance: option.value })}
                      className={"flex min-h-[105px] items-start gap-3 rounded-xl border p-4 text-left transition " + (selected ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600" : "border-slate-200 bg-white hover:border-slate-300")}>
                      <Icon size={18} className={selected ? "text-blue-700" : "text-slate-500"}/>
                      <span className="min-w-0 flex-1"><strong className="block text-sm text-slate-900">{option.label}</strong><span className="mt-1 block text-xs leading-5 text-slate-500">{option.detail}</span></span>
                      {selected ? <Check size={16} className="shrink-0 text-blue-700"/> : null}
                    </button>;
                  })}
                </div>
                <p className="mt-3 text-xs leading-5 text-slate-500">Device mode follows your operating system’s light or dark appearance and updates automatically.</p>
              </section>
              <section className="border-t border-slate-200 pt-6">
                <div className="mb-4 flex items-center gap-3"><Laptop size={18} className="text-slate-500"/><div><h3 className="text-sm font-semibold text-slate-900">Layout and motion</h3><p className="mt-1 text-xs text-slate-500">Adjust workspace spacing and animation.</p></div></div>
                <div className="divide-y divide-slate-200 border-y border-slate-200">
                  <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                    <div><p className="text-xs font-semibold text-slate-900">Content density</p><p className="mt-1 text-[11px] text-slate-500">Choose comfortable or compact spacing.</p></div>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-64">
                      {(["comfortable", "compact"] as const).map(value => <button key={value} type="button" aria-pressed={preferences.density === value} onClick={() => updatePreferences({ density: value })}
                        className={"min-h-9 rounded-lg px-3 text-xs font-semibold capitalize " + (preferences.density === value ? "bg-white text-slate-950 shadow-sm" : "text-slate-500")}>{value}</button>)}
                    </div>
                  </div>
                  <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                    <div><p className="text-xs font-semibold text-slate-900">Motion</p><p className="mt-1 text-[11px] text-slate-500">Respect your device setting or reduce interface movement.</p></div>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-64">
                      {([{ value: "system", label: "Device default" }, { value: "reduce", label: "Reduce motion" }] as { value: MotionPreference; label: string }[]).map(option => <button key={option.value} type="button" aria-pressed={preferences.motion === option.value} onClick={() => updatePreferences({ motion: option.value })}
                        className={"min-h-9 rounded-lg px-3 text-xs font-semibold " + (preferences.motion === option.value ? "bg-white text-slate-950 shadow-sm" : "text-slate-500")}>{option.label}</button>)}
                    </div>
                  </div>
                </div>
              </section>
              <button type="button" onClick={resetPreferences} className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-950"><RotateCcw size={14}/> Reset display preferences</button>
            </div> : null}

            {activeTab === "privacy" ? <div className="space-y-6">
              <section>
                <h3 className="text-sm font-semibold text-slate-900">Your account data</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">Download a copy of the basic account information currently available to this portal.</p>
                <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
                  <DetailRow label="Account name">{account?.displayName || "Not provided"}</DetailRow>
                  <DetailRow label="Email verification">{account?.emailVerified ? "Verified" : "Not verified"}</DetailRow>
                  <DetailRow label="Phone verification">{account?.phoneVerified ? "Verified" : "Not verified"}</DetailRow>
                  <DetailRow label="Member since">{memberSince}</DetailRow>
                </div>
                <button type="button" onClick={exportAccountSummary} disabled={exporting} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"><Download size={15}/>{exporting ? "Preparing export…" : "Export account summary"}</button>
              </section>
              <section className="border-t border-slate-200 pt-5">
                <div className="flex items-center gap-2"><ShieldCheck size={17} className="text-emerald-700"/><h3 className="text-sm font-semibold text-slate-900">Privacy and credentials</h3></div>
                <p className="mt-2 text-xs leading-6 text-slate-600">This export never includes your password, session token or cloud-provider API tokens. Provider credentials are used for account inspection and are not saved by this portal.</p>
              </section>
            </div> : null}
          </section>

          {message ? <p className={"mt-4 rounded-xl px-4 py-3 text-xs leading-5 " + (messageTone === "error" ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800")} role="status">{message}</p> : null}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-28">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">Currently viewing</p>
            <div className="mt-3 flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-blue-50 text-blue-700"><SelectedIcon size={17}/></span><div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{selectedTab.label}</p><p className="mt-1 text-[11px] text-slate-500">{selectedTab.description}</p></div></div>
            <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
              {tabs.filter(tab => tab.id !== activeTab).map(tab => {
                const Icon = tab.icon;
                return <button key={tab.id} type="button" onClick={() => { setActiveTab(tab.id); setMessage(""); }} className="flex min-h-11 w-full items-center gap-3 text-left text-xs font-medium text-slate-600 transition hover:text-blue-700"><Icon size={15}/><span className="flex-1">{tab.label}</span><ArrowRight size={13}/></button>;
              })}
            </div>
          </section>
          <section className="rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center gap-2"><Zap size={17} className="text-blue-700"/><h2 className="text-sm font-semibold text-slate-950">Quick access</h2></div>
            <div className="mt-3 divide-y divide-slate-100">
              {[["/deploy", "Cloud providers"], ["/console", "Operator console"], ["/status", "Network status"], ["/guide", "Setup guide"], ["/search", "Ever Intelligent"]].map(([href, label]) => <Link key={href} href={href} className="flex min-h-11 items-center justify-between gap-3 text-xs font-medium text-slate-600 transition hover:text-blue-700"><span>{label}</span><ArrowRight size={14}/></Link>)}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
