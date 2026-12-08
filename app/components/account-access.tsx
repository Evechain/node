"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, Mail, UserRound } from "lucide-react";

export default function AccountAccess({ serviceAvailable=false }) {
  const router=useRouter();
  const [mode,setMode]=useState("login");
  const [displayName,setDisplayName]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [showPassword,setShowPassword]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response=await fetch(mode==="login"?"/api/account/login":"/api/account/register",{
        method:"POST",headers:{"content-type":"application/json",accept:"application/json"},
        body:JSON.stringify({displayName,email,password}),cache:"no-store"
      });
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"Your account request could not be completed.");
      setPassword("");
      router.refresh();
    } catch(cause) {
      setError(cause.message||"Your account request could not be completed.");
    } finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-white text-slate-950">
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_.95fr]">
      <section className="hidden min-h-screen flex-col justify-between bg-slate-950 px-12 py-10 text-white lg:flex xl:px-20">
        <a href="/" className="flex w-fit items-center gap-3" aria-label="Evechain home">
          <span className="grid size-12 place-items-center rounded-xl bg-white/10"><img src="/evechain-mark.svg" alt="" className="size-7 brightness-0 invert"/></span>
          <span className="grid"><strong className="text-sm font-extrabold tracking-[.17em]">EVECHAIN</strong><small className="mt-1 text-[10px] font-semibold tracking-[.18em] text-slate-400">NODE SERVICES</small></span>
        </a>
        <div className="max-w-xl pb-12">
          <p className="mb-5 text-[11px] font-bold uppercase tracking-[.2em] text-blue-300">Your Evechain workspace</p>
          <h1 className="font-display text-5xl font-semibold leading-[1.07] tracking-[-.055em] xl:text-6xl">Your network work, in one place.</h1>
          <p className="mt-7 max-w-lg text-base leading-8 text-slate-300">Sign in to access node deployment, network service status and your operator workspace.</p>
          <div className="mt-10 grid max-w-md grid-cols-3 border-y border-white/15 py-5">
            <div><p className="text-xs font-semibold">Infrastructure</p><p className="mt-1 text-[11px] text-slate-400">Your cloud</p></div>
            <div className="border-l border-white/15 pl-4"><p className="text-xs font-semibold">Operations</p><p className="mt-1 text-[11px] text-slate-400">Your node</p></div>
            <div className="border-l border-white/15 pl-4"><p className="text-xs font-semibold">Identity</p><p className="mt-1 text-[11px] text-slate-400">Your access</p></div>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">Evechain Node Services · Beta</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-[440px]">
          <a href="/" className="mb-12 flex w-fit items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" alt="" className="size-6 brightness-0 invert"/></span>
            <span className="grid"><strong className="text-xs font-extrabold tracking-[.16em]">EVECHAIN</strong><small className="mt-1 text-[9px] font-semibold tracking-[.18em] text-slate-500">NODE SERVICES</small></span>
          </a>

          <div className="mb-8">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[.18em] text-blue-700">Evechain account</p>
            <h2 className="font-display text-4xl font-semibold tracking-[-.05em]">{mode==="login"?"Welcome back.":"Create your account."}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">{mode==="login"?"Sign in to continue to Evechain Node Services.":"Create an account to access the Evechain Node Services workspace."}</p>
          </div>

          {!serviceAvailable && <div className="mb-6 border-y border-amber-200 bg-amber-50 px-4 py-4 text-sm leading-6 text-amber-900" role="status">The account service is not initialized in this environment. Sign-in and registration are disabled until the account database migration is applied.</div>}

          <form className="space-y-5" onSubmit={submit}>
            {mode==="register" && <div>
              <label htmlFor="account-name" className="mb-2 block text-xs font-semibold text-slate-700">Your name</label>
              <div className="relative"><UserRound size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input id="account-name" autoComplete="name" required minLength={2} maxLength={80} value={displayName} onChange={event=>setDisplayName(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-3 text-sm outline-none focus:border-blue-700" placeholder="Your display name"/></div>
            </div>}
            <div>
              <label htmlFor="account-email" className="mb-2 block text-xs font-semibold text-slate-700">Email address</label>
              <div className="relative"><Mail size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input id="account-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-3 text-sm outline-none focus:border-blue-700" placeholder="you@example.com"/></div>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between gap-3"><label htmlFor="account-password" className="block text-xs font-semibold text-slate-700">Password</label>{mode==="register"&&<span className="text-[10px] text-slate-400">15 characters minimum</span>}</div>
              <div className="relative">
                <KeyRound size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/>
                <input id="account-password" type={showPassword?"text":"password"} autoComplete={mode==="login"?"current-password":"new-password"} required minLength={mode==="register"?15:1} maxLength={128} value={password} onChange={event=>setPassword(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-12 text-sm outline-none focus:border-blue-700" placeholder="Enter your password"/>
                <button type="button" onClick={()=>setShowPassword(value=>!value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button>
              </div>
            </div>
            {error&&<p className="border-l-2 border-rose-500 bg-rose-50 px-3 py-2.5 text-sm leading-6 text-rose-800" role="alert">{error}</p>}
            <button type="submit" disabled={busy||!serviceAvailable} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">{busy?"Please wait…":mode==="login"?"Sign in to Evechain":"Create Evechain account"}<ArrowRight size={16}/></button>
          </form>

          <div className="mt-7 border-t border-slate-200 pt-6 text-center text-sm text-slate-600">
            {mode==="login"?"New to Evechain?":"Already have an account?"}{" "}
            <button type="button" onClick={()=>{setMode(mode==="login"?"register":"login");setError("");}} className="font-semibold text-blue-700 hover:text-blue-900">{mode==="login"?"Create account":"Sign in"}</button>
          </div>
          <div className="mt-8 flex items-start gap-3 border-t border-slate-100 pt-5 text-[11px] leading-5 text-slate-500"><LockKeyhole size={15} className="mt-0.5 shrink-0 text-slate-400"/><p>Your account protects access to this portal. Managing an individual Node Agent still requires its own operator authentication.</p></div>
          <p className="mt-10 text-center text-[10px] leading-5 text-slate-400">Node Services account access · Email ownership is not yet verified by this portal.</p>
        </div>
      </section>
    </div>
  </main>;
}
