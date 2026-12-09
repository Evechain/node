"use client";

import { useEffect, useState, type FormEvent } from "react";
import OperationOverlay from "./operation-overlay";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Mail,
  MessageCircle, Phone, ShieldCheck, UserRound
} from "lucide-react";
import { SiGithub, SiGoogle } from "@icons-pack/react-simple-icons";

type Mode = "login" | "signup";
type Method = "email" | "phone";
type Phase = "enter" | "verify";

export default function AccountAccess({ serviceAvailable = false }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [method, setMethod] = useState<Method>("email");
  const [phase, setPhase] = useState<Phase>("enter");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [telegramUrl, setTelegramUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    if (authError) setError(authError);
  }, []);

  function resetEntry(nextMethod: Method = "email") {
    setPhase("enter");
    setMethod(nextMethod);
    setChallengeId("");
    setTelegramUrl("");
    setCode("");
    setError("");
    setNotice("");
  }

  function chooseMode(nextMode: Mode) {
    setMode(nextMode);
    resetEntry("email");
  }

  async function readResponse(response: Response) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Your request could not be completed.");
    return data;
  }

  async function submitEmailAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "signup") {
        if (displayName.trim().length < 2) throw new Error("Enter your name (at least two characters).");
        if (password !== confirmPassword) throw new Error("Your passwords do not match.");
        if (password.length < 15) throw new Error("Use a password with at least 15 characters.");
        const response = await fetch("/api/account/register", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ email, displayName, password }),
          cache: "no-store"
        });
        await readResponse(response);
      } else {
        const response = await fetch("/api/account/login", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ email, password }),
          cache: "no-store"
        });
        await readResponse(response);
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (mode === "signup" ? "Could not create your account." : "Sign in failed."));
    } finally {
      setBusy(false);
    }
  }

  async function startPhoneVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/account/verify/phone", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ phone, displayName }),
        cache: "no-store"
      });
      const data = await readResponse(response);
      setChallengeId(data.challengeId);
      setTelegramUrl(data.telegramUrl || "");
      setCode("");
      setPhase("verify");
      setNotice("Open the Evechain Telegram bot, share your own phone contact, and the bot will send your six-digit code.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start phone verification.");
    } finally {
      setBusy(false);
    }
  }

  async function completePhoneVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/verify/complete", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ challengeId, code }),
        cache: "no-store"
      });
      await readResponse(response);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify the code.");
    } finally {
      setBusy(false);
    }
  }

  const submitHandler = phase === "verify"
    ? completePhoneVerification
    : method === "phone"
      ? startPhoneVerification
      : submitEmailAccount;

  const title = phase === "verify"
    ? "Check your Telegram code"
    : mode === "signup"
      ? "Create your account"
      : "Welcome back";
  const description = phase === "verify"
    ? "Enter the six-digit code sent by the Evechain Telegram bot."
    : mode === "signup"
      ? "Create your Evechain account with your email address and a password."
      : "Sign in to your Evechain Node Services account.";

  return (
    <>
    <OperationOverlay
      status={busy ? "running" : error ? "error" : notice ? "success" : null}
      title={busy
        ? phase === "verify" ? "Verifying your phone" : mode === "signup" ? "Creating your Evechain account" : "Signing in"
        : error ? "Account access failed" : "Verification started"}
      message={busy
        ? phase === "verify"
          ? "Evechain is validating your verification code."
          : method === "phone"
            ? "Evechain is creating a secure phone-verification challenge."
            : mode === "signup"
              ? "Evechain is securely creating your account."
              : "Evechain is verifying your account credentials."
        : error || notice}
      onDismiss={() => {
        setError("");
        setNotice("");
      }}
    />
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-950 sm:px-6">
      <div className="w-full max-w-[440px]">
        <a href="/" className="mb-8 flex w-fit items-center gap-3" aria-label="Evechain home">
          <span className="grid size-10 place-items-center rounded-xl bg-slate-950">
            <img src="/evechain-mark.svg" alt="" className="size-6 brightness-0 invert" />
          </span>
          <span className="grid">
            <strong className="text-xs font-extrabold tracking-[.16em]">EVECHAIN</strong>
            <small className="mt-1 text-[9px] font-semibold tracking-[.18em] text-slate-500">NODE SERVICES</small>
          </span>
        </a>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="account-title">
          <div className="mb-7">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Evechain account</p>
            <h1 id="account-title" className="font-display text-3xl font-semibold tracking-[-.045em]">{title}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
          </div>

          {phase === "enter" && (
            <div className="mb-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1" aria-label="Account action">
              <button type="button" aria-pressed={mode === "login"} onClick={() => chooseMode("login")}
                className={"min-h-10 rounded-lg px-3 text-sm font-semibold transition " + (mode === "login" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-900")}>
                Log in
              </button>
              <button type="button" aria-pressed={mode === "signup"} onClick={() => chooseMode("signup")}
                className={"min-h-10 rounded-lg px-3 text-sm font-semibold transition " + (mode === "signup" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-900")}>
                Sign up
              </button>
            </div>
          )}

          {!serviceAvailable && (
            <div className="mb-5 border-l-2 border-amber-500 bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-900" role="status">
              Account access is temporarily unavailable because the account database is not ready.
            </div>
          )}

          {phase === "enter" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <a href={serviceAvailable ? "/api/account/oauth/google" : undefined} aria-disabled={!serviceAvailable}
                  onClick={event => { if (!serviceAvailable) event.preventDefault(); }}
                  className={"flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 " + (!serviceAvailable ? "pointer-events-none opacity-50" : "")}>
                  <SiGoogle size={17} color="#4285F4" /> Google
                </a>
                <a href={serviceAvailable ? "/api/account/oauth/github" : undefined} aria-disabled={!serviceAvailable}
                  onClick={event => { if (!serviceAvailable) event.preventDefault(); }}
                  className={"flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 " + (!serviceAvailable ? "pointer-events-none opacity-50" : "")}>
                  <SiGithub size={17} /> GitHub
                </a>
              </div>
              <div className="my-6 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                <span>{method === "email" ? "or use email and password" : "or verify by Telegram"}</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
              {method === "phone" && (
                <button type="button" onClick={() => resetEntry("email")} className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-900">
                  <ArrowLeft size={14} /> Back to email signup
                </button>
              )}
            </>
          )}

          {phase === "verify" && (
            <button type="button" onClick={() => resetEntry("phone")} className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-900">
              <ArrowLeft size={14} /> Change phone number
            </button>
          )}

          <form className="space-y-4" onSubmit={submitHandler}>
            {phase === "enter" && method === "email" && (
              <>
                {mode === "signup" && (
                  <div>
                    <label htmlFor="account-name" className="mb-2 block text-xs font-semibold text-slate-700">Your name</label>
                    <div className="relative">
                      <UserRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input id="account-name" autoComplete="name" required minLength={2} maxLength={80} value={displayName} onChange={event => setDisplayName(event.target.value)}
                        className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="Your name" />
                    </div>
                  </div>
                )}
                <div>
                  <label htmlFor="account-email" className="mb-2 block text-xs font-semibold text-slate-700">Email address</label>
                  <div className="relative">
                    <Mail size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input id="account-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)}
                      className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="you@example.com" />
                  </div>
                </div>
                <div>
                  <label htmlFor="account-password" className="mb-2 block text-xs font-semibold text-slate-700">Password</label>
                  <div className="relative">
                    <KeyRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input id="account-password" type={showPassword ? "text" : "password"} autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      required minLength={mode === "signup" ? 15 : 1} maxLength={128} value={password} onChange={event => setPassword(event.target.value)}
                      className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-12 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder={mode === "signup" ? "At least 15 characters" : "Enter your password"} />
                    <button type="button" onClick={() => setShowPassword(value => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label={showPassword ? "Hide password" : "Show password"}>
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                {mode === "signup" && (
                  <>
                    <div>
                      <label htmlFor="account-confirm-password" className="mb-2 block text-xs font-semibold text-slate-700">Confirm password</label>
                      <input id="account-confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={15} maxLength={128}
                        value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}
                        className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="Enter the same password again" />
                    </div>
                    <p className="text-[11px] leading-5 text-slate-500">
                      You can create an account without Telegram. Your account will be active, but this free email-sending setup cannot verify ownership of the email address yet.
                    </p>
                  </>
                )}
              </>
            )}

            {phase === "enter" && method === "phone" && (
              <>
                {mode === "signup" && (
                  <div>
                    <label htmlFor="account-name-phone" className="mb-2 block text-xs font-semibold text-slate-700">Your name</label>
                    <div className="relative">
                      <UserRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input id="account-name-phone" autoComplete="name" required minLength={2} maxLength={80} value={displayName} onChange={event => setDisplayName(event.target.value)}
                        className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="Your name" />
                    </div>
                  </div>
                )}
                <div>
                  <label htmlFor="account-phone" className="mb-2 block text-xs font-semibold text-slate-700">Phone number</label>
                  <div className="relative">
                    <Phone size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input id="account-phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={20} value={phone} onChange={event => setPhone(event.target.value)}
                      className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="+2348012345678" />
                  </div>
                  <p className="mt-2 text-[11px] leading-5 text-slate-500">Optional alternative: the Evechain Telegram bot verifies that you control the phone number. No SMS or WhatsApp charge.</p>
                </div>
              </>
            )}

            {phase === "verify" && (
              <div>
                <label htmlFor="account-code" className="mb-2 block text-xs font-semibold text-slate-700">Six-digit verification code</label>
                <input id="account-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required minLength={6} maxLength={6}
                  value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="min-h-14 w-full rounded-xl border border-slate-200 bg-white text-center font-mono text-2xl tracking-[.35em] outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="000000" />
                {telegramUrl && (
                  <a href={telegramUrl} target="_blank" rel="noreferrer" className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-sm font-semibold text-blue-800">
                    <MessageCircle size={16} /> Open Evechain Telegram bot <ArrowRight size={14} />
                  </a>
                )}
                <p className="mt-3 text-xs leading-5 text-slate-500">The Telegram bot sends the code after you share your own phone contact. Codes expire after 10 minutes.</p>
              </div>
            )}


            <button type="submit" disabled={busy || !serviceAvailable} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              {busy
                ? "Please wait…"
                : phase === "verify"
                  ? "Verify and continue"
                  : method === "phone"
                    ? "Continue with Telegram"
                    : mode === "signup"
                      ? "Create account"
                      : "Log in"}
              <ArrowRight size={16} />
            </button>
          </form>

          {phase === "enter" && method === "email" && (
            <button type="button" onClick={() => resetEntry("phone")} className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-900">
              <Phone size={13} /> {mode === "signup" ? "Use Telegram instead (optional)" : "Sign in with Telegram instead"}
            </button>
          )}
          {phase === "enter" && method === "phone" && (
            <button type="button" onClick={() => resetEntry("email")} className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-900">
              <Mail size={13} /> Back to email and password
            </button>
          )}

          <div className="mt-7 flex items-start gap-3 border-t border-slate-100 pt-5 text-[11px] leading-5 text-slate-500">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-slate-400" />
            <p>Passwords are securely hashed. Telegram phone verification is optional. Email/password accounts are marked unverified until email ownership can be confirmed.</p>
          </div>
        </section>

        <p className="mt-6 text-center text-[10px] leading-5 text-slate-400">Evechain Node Services · Secure account access</p>
      </div>
    </main>
    </>
  );
}
