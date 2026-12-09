"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowRight, Check, Download, Laptop, LogOut, Moon, Monitor, RotateCcw,
  ShieldCheck, Smartphone, Sun, UserRound, Palette, Database,
  CircleUserRound, Shield, Accessibility, LayoutDashboard, Cloud, Boxes,
  TerminalSquare, BookOpen, Activity
} from "lucide-react";
import { useThemePreferences, type Appearance, type MotionPreference, type TextSize } from "./theme-provider";
import OperationOverlay from "./operation-overlay";

type AccountSummary = {
  displayName?: string | null;
  email?: string | null;
  phoneE164?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  createdAt?: number | string | null;
} | null;

type SettingsTab = "profile" | "security" | "display" | "accessibility" | "workspace" | "privacy";

const tabs: { id: SettingsTab; label: string; description: string; icon: typeof UserRound }[] = [
  { id: "profile", label: "Profile", description: "Your personal account information", icon: CircleUserRound },
  { id: "security", label: "Sign-in & Security", description: "Sign-in methods and account protection", icon: Shield },
  { id: "display", label: "Display & Layout", description: "Theme and workspace density", icon: Palette },
  { id: "accessibility", label: "Accessibility", description: "Text size, motion and comfortable navigation", icon: Accessibility },
  { id: "workspace", label: "Workspace", description: "Shortcuts and workspace destinations", icon: LayoutDashboard },
  { id: "privacy", label: "Data & Privacy", description: "Your account data and privacy controls", icon: Database }
];

const workspaceLinks: { href: string; label: string; description: string; icon: typeof LayoutDashboard }[] = [
  { href: "/dashboard", label: "Dashboard", description: "Your workspace overview", icon: LayoutDashboard },
  { href: "/deployments", label: "Deployments", description: "Review the deployment centre", icon: Boxes },
  { href: "/deploy", label: "Cloud providers", description: "Browse supported VPS providers", icon: Cloud },
  { href: "/console", label: "Operator console", description: "Manage an existing Node Agent", icon: TerminalSquare },
  { href: "/status", label: "Network status", description: "Review network readiness", icon: Activity },
  { href: "/guide", label: "Guides and documentation", description: "Read setup and operating guides", icon: BookOpen }
];

const appearanceOptions: { value: Appearance; label: string; icon: typeof Monitor }[] = [
  { value: "system", label: "Follow device", icon: Smartphone },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon }
];

function formatDate(value?: number | string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(date);
}

function Verification({ verified }: { verified: boolean }) {
  return <span className={"inline-flex items-center gap-1.5 text-[11px] font-medium " + (verified ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>
    <span className={"size-1.5 rounded-full " + (verified ? "bg-emerald-500" : "bg-amber-500")} />
    {verified ? "Verified" : "Not verified"}
  </span>;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex flex-col gap-2 border-b border-slate-200 py-4 last:border-b-0 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
    <span className="text-xs font-medium text-slate-500">{label}</span>
    <div className="min-w-0 text-sm text-slate-900 dark:text-slate-100 sm:text-right">{children}</div>
  </div>;
}

function SettingRow({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <div className="flex flex-col justify-between gap-3 border-b border-slate-200 py-5 last:border-b-0 dark:border-slate-700 sm:flex-row sm:items-center">
    <div className="min-w-0">
      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</p>
      <p className="mt-1 max-w-xl text-xs leading-5 text-slate-500">{description}</p>
    </div>
    <div className="shrink-0">{children}</div>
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
      showMessage("I've exported your account summary.");
    } catch {
      showMessage("The account summary could not be exported on this device.", "error");
    } finally {
      setExporting(false);
    }
  }

  function resetPreferences() {
    updatePreferences({ appearance: "system", density: "comfortable", motion: "system", textSize: "standard" });
    showMessage("I've reset your display and accessibility preferences to the device defaults.");
  }

  const memberSince = formatDate(account?.createdAt);
  const email = account?.email || "No email address attached";
  const phone = account?.phoneE164 || "No phone number attached";
  const selectedTab = tabs.find(tab => tab.id === activeTab)!;
  const SelectedIcon = selectedTab.icon;

  return (
    <>
    <OperationOverlay
      status={signingOut || exporting ? "running" : message ? messageTone === "error" ? "error" : "success" : null}
      title={signingOut ? "Signing out" : exporting ? "Preparing account export" : messageTone === "error" ? "Settings action failed" : "Settings updated"}
      message={signingOut
        ? "I'm securely ending this browser session."
        : exporting
          ? "I'm preparing your account summary for download."
          : message}
      onDismiss={() => setMessage("")}
    />
    <main id="main-content" className="mx-auto w-full max-w-[1120px] px-4 pb-16 pt-8 sm:px-7 lg:px-10 lg:pt-11">
      <header className="mb-7 flex flex-col justify-between gap-4 border-b border-slate-200 pb-7 dark:border-slate-700 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Workspace preferences</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-50 sm:text-4xl">Settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">Manage your profile, security, workspace and personal preferences.</p>
        </div>
        <Link href="/dashboard" className="inline-flex min-h-10 w-fit items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-800 dark:text-blue-300">Back to dashboard <ArrowRight size={15}/></Link>
      </header>

      <div className="mb-7 border-b border-slate-200 dark:border-slate-700">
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
              aria-controls="settings-tab-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => { setActiveTab(tab.id); setMessage(""); }}
              className={"inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-3 text-xs font-semibold transition sm:px-4 " + (selected ? "border-blue-600 text-blue-700 dark:text-blue-300" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200")}
            >
              <Icon size={15}/>
              <span>{tab.label}</span>
            </button>;
          })}
        </div>
      </div>

      <section id="settings-tab-panel" role="tabpanel" aria-labelledby={"settings-tab-" + activeTab} tabIndex={0} className="min-w-0">
        <div className="mb-6 flex items-center gap-3 border-b border-slate-200 pb-5 dark:border-slate-700">
          <SelectedIcon size={19} className="shrink-0 text-blue-700 dark:text-blue-300"/>
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">{selectedTab.label}</h2>
            <p className="mt-1 text-xs text-slate-500">{selectedTab.description}</p>
          </div>
        </div>

        {activeTab === "profile" ? <div>
          <div className="mb-6 flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-full bg-slate-950 text-xl font-bold text-white dark:bg-slate-200 dark:text-slate-950">{(account?.displayName || account?.email || "E").trim().charAt(0).toUpperCase()}</span>
            <div className="min-w-0">
              <h3 className="break-words text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">{account?.displayName || "Evechain member"}</h3>
              <p className="mt-1 break-all text-xs text-slate-500">{email}</p>
            </div>
          </div>
          <div className="border-y border-slate-200 dark:border-slate-700">
            <DetailRow label="Display name"><span className="break-words font-semibold">{account?.displayName || "Not provided"}</span></DetailRow>
            <DetailRow label="Email address"><span className="break-all">{email}</span></DetailRow>
            <DetailRow label="Phone number"><span className="break-all">{phone}</span></DetailRow>
            <DetailRow label="Member since">{memberSince}</DetailRow>
          </div>
          <p className="mt-4 text-xs leading-6 text-slate-500">Your profile information is shown from your Evechain account. Editing profile details will be enabled when the account service supports secure profile updates.</p>
        </div> : null}

        {activeTab === "security" ? <div>
          <section>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sign-in methods and verification</h3>
            <div className="mt-3 border-y border-slate-200 dark:border-slate-700">
              <DetailRow label="Email and password">
                <span className="break-all">{email}</span>
              </DetailRow>
              <DetailRow label="Email verification"><Verification verified={Boolean(account?.emailVerified)}/></DetailRow>
              <DetailRow label="Phone verification">
                <span className="flex flex-wrap items-center gap-3 sm:justify-end"><span className="break-all">{phone}</span><Verification verified={Boolean(account?.phoneVerified)}/></span>
              </DetailRow>
            </div>
          </section>
          <section className="mt-7 border-t border-slate-200 pt-6 dark:border-slate-700">
            <div className="flex items-center gap-2"><ShieldCheck size={17} className="text-emerald-700 dark:text-emerald-300"/><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">This device</h3></div>
            <p className="mt-2 text-xs leading-6 text-slate-600 dark:text-slate-400">This browser is signed in to your Evechain account. Signing out clears this browser’s account session.</p>
            <button type="button" onClick={signOutThisDevice} disabled={signingOut} className="mt-4 inline-flex min-h-10 items-center gap-2 border-b border-rose-300 pb-1 text-xs font-semibold text-rose-700 transition hover:border-rose-600 hover:text-rose-800 disabled:opacity-60 dark:text-rose-300"><LogOut size={15}/>{signingOut ? "Signing out…" : "Sign out on this device"}</button>
          </section>
          <p className="mt-6 border-t border-slate-200 pt-5 text-xs leading-6 text-slate-500 dark:border-slate-700">Passwords, recovery secrets and cloud-provider credentials are never displayed in Settings.</p>
        </div> : null}

        {activeTab === "display" ? <div>
          <section>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Appearance</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">Follow your device automatically or choose a fixed theme.</p>
            <div className="mt-3 flex flex-wrap gap-5 border-b border-slate-200 dark:border-slate-700">
              {appearanceOptions.map(option => {
                const Icon = option.icon;
                const selected = preferences.appearance === option.value;
                return <button key={option.value} type="button" aria-pressed={selected} onClick={() => updatePreferences({ appearance: option.value })}
                  className={"inline-flex min-h-12 items-center gap-2 border-b-2 px-1 text-xs font-semibold transition " + (selected ? "border-blue-600 text-blue-700 dark:text-blue-300" : "border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200")}>
                  <Icon size={16}/>{option.label}{selected ? <Check size={14}/> : null}
                </button>;
              })}
            </div>
          </section>
          <section className="mt-7 border-t border-slate-200 pt-6 dark:border-slate-700">
            <SettingRow title="Content density" description="Comfortable spacing or a more compact workspace.">
              <div className="flex items-center gap-4">
                {(["comfortable", "compact"] as const).map(value => <button key={value} type="button" aria-pressed={preferences.density === value} onClick={() => updatePreferences({ density: value })}
                  className={"border-b-2 px-1 py-2 text-xs font-semibold capitalize " + (preferences.density === value ? "border-blue-600 text-blue-700 dark:text-blue-300" : "border-transparent text-slate-500")}>{value}</button>)}
              </div>
            </SettingRow>
          </section>
        </div> : null}

        {activeTab === "accessibility" ? <div>
          <SettingRow title="Text size" description="Increase interface text size for improved readability.">
            <div className="flex items-center gap-4">
              {([{ value: "standard", label: "Standard" }, { value: "large", label: "Larger" }] as { value: TextSize; label: string }[]).map(option => <button key={option.value} type="button" aria-pressed={preferences.textSize === option.value} onClick={() => updatePreferences({ textSize: option.value })}
                className={"border-b-2 px-1 py-2 text-xs font-semibold " + (preferences.textSize === option.value ? "border-blue-600 text-blue-700 dark:text-blue-300" : "border-transparent text-slate-500")}>{option.label}</button>)}
            </div>
          </SettingRow>
          <SettingRow title="Reduce motion" description="Use fewer transitions and animations, or follow your device accessibility preference.">
            <div className="flex items-center gap-4">
              {([{ value: "system", label: "Device default" }, { value: "reduce", label: "Reduce" }] as { value: MotionPreference; label: string }[]).map(option => <button key={option.value} type="button" aria-pressed={preferences.motion === option.value} onClick={() => updatePreferences({ motion: option.value })}
                className={"border-b-2 px-1 py-2 text-xs font-semibold " + (preferences.motion === option.value ? "border-blue-600 text-blue-700 dark:text-blue-300" : "border-transparent text-slate-500")}>{option.label}</button>)}
            </div>
          </SettingRow>
          <div className="mt-6 border-t border-slate-200 pt-5 text-xs leading-6 text-slate-500 dark:border-slate-700">
            Keyboard navigation is supported across workspace controls. In Settings, use the left and right arrow keys to move between tabs.
          </div>
        </div> : null}

        {activeTab === "workspace" ? <div>
          <p className="mb-4 text-xs leading-6 text-slate-500">Jump directly to the main areas of your Evechain workspace.</p>
          <div className="border-y border-slate-200 dark:border-slate-700">
            {workspaceLinks.map(({ href, label, description, icon: RouteIcon }) => <Link key={href} href={href} className="flex min-h-[66px] items-center gap-3 border-b border-slate-200 py-3 last:border-b-0 dark:border-slate-700">
              <RouteIcon size={17} className="shrink-0 text-slate-500"/>
              <span className="min-w-0 flex-1"><strong className="block text-xs font-semibold text-slate-900 dark:text-slate-100">{label}</strong><small className="mt-1 block text-[11px] text-slate-500">{description}</small></span>
              <ArrowRight size={15} className="shrink-0 text-slate-400"/>
            </Link>)}
          </div>
          <div className="mt-6 flex items-start gap-3 border-t border-slate-200 pt-5 dark:border-slate-700">
            <Laptop size={17} className="mt-0.5 shrink-0 text-slate-500"/>
            <div><p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Search shortcut</p><p className="mt-1 text-xs leading-5 text-slate-500">Press Command + K on Mac or Control + K on Windows to open EVE Intelligence.</p></div>
          </div>
        </div> : null}

        {activeTab === "privacy" ? <div>
          <section>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Your account data</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">Download the basic account information currently available to this portal.</p>
            <div className="mt-3 border-y border-slate-200 dark:border-slate-700">
              <DetailRow label="Account name">{account?.displayName || "Not provided"}</DetailRow>
              <DetailRow label="Email verification">{account?.emailVerified ? "Verified" : "Not verified"}</DetailRow>
              <DetailRow label="Phone verification">{account?.phoneVerified ? "Verified" : "Not verified"}</DetailRow>
              <DetailRow label="Member since">{memberSince}</DetailRow>
            </div>
            <button type="button" onClick={exportAccountSummary} disabled={exporting} className="mt-5 inline-flex min-h-10 items-center gap-2 border-b border-slate-300 pb-1 text-xs font-semibold text-slate-700 transition hover:border-blue-600 hover:text-blue-700 disabled:opacity-60 dark:text-slate-200"><Download size={15}/>{exporting ? "Preparing export…" : "Export account summary"}</button>
          </section>
          <section className="mt-7 border-t border-slate-200 pt-6 dark:border-slate-700">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Privacy and credentials</h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">The export does not include passwords, session tokens or cloud-provider API tokens. Verified provider credentials are encrypted in your Evechain account vault. They remain connected after sign-out and can be removed from the Providers page.</p>
          </section>
          <button type="button" onClick={resetPreferences} className="mt-7 inline-flex min-h-10 items-center gap-2 border-b border-slate-300 pb-1 text-xs font-semibold text-slate-600 hover:text-slate-950 dark:text-slate-300"><RotateCcw size={14}/> Reset local preferences</button>
        </div> : null}
      </section>

    </main>
    </>
  );
}
