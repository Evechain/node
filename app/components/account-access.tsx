"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Mail,
  MessageCircle, Phone, ShieldCheck, UserRound
} from "lucide-react";

type Method = "email" | "phone" | "password";
type Phase = "enter" | "verify";

export default function AccountAccess({ serviceAvailable=false }) {
  const router=useRouter();
  const [method,setMethod]=useState<Method>("email");
  const [phase,setPhase]=useState<Phase>("enter");
  const [displayName,setDisplayName]=useState("");
  const [email,setEmail]=useState("");
  const [phone,setPhone]=useState("");
  const [password,setPassword]=useState("");
  const [code,setCode]=useState("");
  const [challengeId,setChallengeId]=useState("");
  const [telegramUrl,setTelegramUrl]=useState("");
  const [sentTo,setSentTo]=useState("");
  const [showPassword,setShowPassword]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const authError=params.get("auth_error");
    if(authError) setError(authError);
  },[]);

  function chooseMethod(next:Method) {
    setMethod(next);
    setPhase("enter");
    setChallengeId("");
    setTelegramUrl("");
    setCode("");
    setError("");
    setNotice("");
  }

  async function readResponse(response:Response) {
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error||"Your request could not be completed.");
    return data;
  }

  async function startVerification(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const isEmail=method==="email";
      const response=await fetch(isEmail?"/api/account/verify/email":"/api/account/verify/phone",{
        method:"POST",
        headers:{"content-type":"application/json",accept:"application/json"},
        body:JSON.stringify(isEmail?{email,displayName}:{phone,displayName}),
        cache:"no-store"
      });
      const data=await readResponse(response);
      setChallengeId(data.challengeId);
      setTelegramUrl(data.telegramUrl||"");
      setSentTo(data.sentTo||phone);
      setCode("");
      setPhase("verify");
      setNotice(isEmail
        ?"A six-digit code has been sent to "+email+". Check your inbox and spam folder."
        :"Open the Evechain Telegram bot, share your own phone contact, and the bot will send your six-digit code here.");
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Could not start verification.");
    } finally {
      setBusy(false);
    }
  }

  async function completeVerification(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response=await fetch("/api/account/verify/complete",{
        method:"POST",
        headers:{"content-type":"application/json",accept:"application/json"},
        body:JSON.stringify({challengeId,code}),
        cache:"no-store"
      });
      await readResponse(response);
      router.refresh();
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Could not verify the code.");
    } finally {
      setBusy(false);
    }
  }

  async function passwordSignIn(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response=await fetch("/api/account/login",{
        method:"POST",
        headers:{"content-type":"application/json",accept:"application/json"},
        body:JSON.stringify({email,password}),
        cache:"no-store"
      });
      await readResponse(response);
      setPassword("");
      router.refresh();
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  const primaryForm=method==="password"?passwordSignIn:phase==="enter"?startVerification:completeVerification;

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
          <p className="mt-7 max-w-lg text-base leading-8 text-slate-300">Use a verified email, a verified Telegram phone number, GitHub or Google to access node deployment and your operator workspace.</p>
          <div className="mt-10 grid max-w-md grid-cols-3 border-y border-white/15 py-5">
            <div><p className="text-xs font-semibold">Infrastructure</p><p className="mt-1 text-[11px] text-slate-400">Your cloud</p></div>
            <div className="border-l border-white/15 pl-4"><p className="text-xs font-semibold">Operations</p><p className="mt-1 text-[11px] text-slate-400">Your node</p></div>
            <div className="border-l border-white/15 pl-4"><p className="text-xs font-semibold">Identity</p><p className="mt-1 text-[11px] text-slate-400">Your access</p></div>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">Evechain Node Services · Beta</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-[460px]">
          <a href="/" className="mb-12 flex w-fit items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" alt="" className="size-6 brightness-0 invert"/></span>
            <span className="grid"><strong className="text-xs font-extrabold tracking-[.16em]">EVECHAIN</strong><small className="mt-1 text-[9px] font-semibold tracking-[.18em] text-slate-500">NODE SERVICES</small></span>
          </a>

          <div className="mb-8">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[.18em] text-blue-700">Evechain account</p>
            <h2 className="font-display text-4xl font-semibold tracking-[-.05em]">
              {phase==="verify"?"Verify your account.":"Welcome to Evechain."}
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              {phase==="verify"?"Enter the one-time code to securely continue.":"Choose how you want to sign in. New accounts are created after successful verification."}
            </p>
          </div>

          {!serviceAvailable&&<div className="mb-6 border-y border-amber-200 bg-amber-50 px-4 py-4 text-sm leading-6 text-amber-900" role="status">The account service is not initialized in this environment. Sign-in is disabled until its database migration is applied.</div>}

          {phase==="enter"&&<div className="mb-7 grid grid-cols-3 border-b border-slate-200" role="tablist" aria-label="Sign-in method">
            <button type="button" role="tab" aria-selected={method==="email"} onClick={()=>chooseMethod("email")} className={"min-h-11 border-b-2 text-xs font-semibold "+(method==="email"?"border-blue-700 text-blue-700":"border-transparent text-slate-500")}>Email code</button>
            <button type="button" role="tab" aria-selected={method==="phone"} onClick={()=>chooseMethod("phone")} className={"min-h-11 border-b-2 text-xs font-semibold "+(method==="phone"?"border-blue-700 text-blue-700":"border-transparent text-slate-500")}>Phone</button>
            <button type="button" role="tab" aria-selected={method==="password"} onClick={()=>chooseMethod("password")} className={"min-h-11 border-b-2 text-xs font-semibold "+(method==="password"?"border-blue-700 text-blue-700":"border-transparent text-slate-500")}>Password</button>
          </div>}

          {phase==="enter"&&method!=="password"&&<div className="mb-7 grid grid-cols-2 gap-3">
            <a href={serviceAvailable?"/api/account/oauth/github":undefined} aria-disabled={!serviceAvailable} onClick={event=>{if(!serviceAvailable)event.preventDefault();}} className={"flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-800 hover:bg-slate-50 "+(!serviceAvailable?"pointer-events-none opacity-50":"")}>
              <span className="grid size-5 place-items-center text-lg font-bold">⌘</span>GitHub
            </a>
            <a href={serviceAvailable?"/api/account/oauth/google":undefined} aria-disabled={!serviceAvailable} onClick={event=>{if(!serviceAvailable)event.preventDefault();}} className={"flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-800 hover:bg-slate-50 "+(!serviceAvailable?"pointer-events-none opacity-50":"")}>
              <span className="font-bold text-base"><span className="text-blue-600">G</span></span>Google
            </a>
          </div>}

          {phase==="enter"&&method!=="password"&&<div className="mb-6 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-400"><span className="h-px flex-1 bg-slate-200"/><span>or continue with {method==="email"?"email":"phone"}</span><span className="h-px flex-1 bg-slate-200"/></div>}

          {phase==="verify"&&<button type="button" onClick={()=>{setPhase("enter");setCode("");setError("");setNotice("");}} className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft size={14}/>Change method</button>}

          <form className="space-y-5" onSubmit={primaryForm}>
            {phase==="enter"&&method==="phone"&&<div>
              <label htmlFor="account-name-phone" className="mb-2 block text-xs font-semibold text-slate-700">Your name (for new accounts)</label>
              <div className="relative"><UserRound size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input id="account-name-phone" autoComplete="name" maxLength={80} value={displayName} onChange={event=>setDisplayName(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-3 text-sm outline-none focus:border-blue-700" placeholder="Your display name"/></div>
            </div>}

            {phase==="enter"&&(method==="email"||method==="password")&&<div>
              <label htmlFor="account-email" className="mb-2 block text-xs font-semibold text-slate-700">Email address</label>
              <div className="relative"><Mail size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input id="account-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-3 text-sm outline-none focus:border-blue-700" placeholder="you@example.com"/></div>
            </div>}

            {phase==="enter"&&method==="password"&&<div>
              <div className="mb-2 flex items-center justify-between gap-3"><label htmlFor="account-password" className="block text-xs font-semibold text-slate-700">Password</label><button type="button" onClick={()=>chooseMethod("email")} className="text-[11px] font-semibold text-blue-700">Use email code instead</button></div>
              <div className="relative">
                <KeyRound size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/>
                <input id="account-password" type={showPassword?"text":"password"} autoComplete="current-password" required maxLength={128} value={password} onChange={event=>setPassword(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-12 text-sm outline-none focus:border-blue-700" placeholder="Enter your password"/>
                <button type="button" onClick={()=>setShowPassword(value=>!value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button>
              </div>
            </div>}

            {phase==="enter"&&method==="email"&&<div>
              <label htmlFor="account-name-email" className="mb-2 block text-xs font-semibold text-slate-700">Your name (for new accounts, optional)</label>
              <div className="relative"><UserRound size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input id="account-name-email" autoComplete="name" maxLength={80} value={displayName} onChange={event=>setDisplayName(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-3 text-sm outline-none focus:border-blue-700" placeholder="Your display name"/></div>
            </div>}

            {phase==="enter"&&method==="phone"&&<div>
              <label htmlFor="account-phone" className="mb-2 block text-xs font-semibold text-slate-700">Phone number (international format)</label>
              <div className="relative"><Phone size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input id="account-phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={20} value={phone} onChange={event=>setPhone(event.target.value)} className="min-h-12 w-full border-b border-slate-300 bg-transparent pl-11 pr-3 text-sm outline-none focus:border-blue-700" placeholder="+2348012345678"/></div>
            </div>}

            {phase==="verify"&&<div>
              <label htmlFor="account-code" className="mb-2 block text-xs font-semibold text-slate-700">Six-digit verification code</label>
              <input id="account-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required minLength={6} maxLength={6} value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,"").slice(0,6))} className="min-h-14 w-full border-b border-slate-300 bg-transparent text-center font-mono text-2xl tracking-[.35em] outline-none focus:border-blue-700" placeholder="000000"/>
              {method==="phone"&&telegramUrl&&<a href={telegramUrl} target="_blank" rel="noreferrer" className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 text-sm font-semibold text-blue-800"><MessageCircle size={17}/>Open Evechain Telegram bot<ArrowRight size={15}/></a>}
              <p className="mt-3 text-xs leading-5 text-slate-500">{method==="email"?"The message is sent by eveschain@gmail.com and expires after 10 minutes.":"The bot sends the code only after you share your own Telegram contact. Codes expire after 10 minutes."}</p>
            </div>}

            {notice&&<p className="flex items-start gap-2 border-l-2 border-blue-600 bg-blue-50 px-3 py-3 text-xs leading-5 text-blue-900" role="status"><CheckCircle2 size={15} className="mt-0.5 shrink-0"/>{notice}</p>}
            {error&&<p className="border-l-2 border-rose-500 bg-rose-50 px-3 py-2.5 text-sm leading-6 text-rose-800" role="alert">{error}</p>}

            <button type="submit" disabled={busy||!serviceAvailable} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              {busy?"Please wait…":phase==="verify"?"Verify and continue":method==="password"?"Sign in with password":method==="email"?"Send email code":"Continue to Telegram verification"}
              <ArrowRight size={16}/>
            </button>
          </form>

          {phase==="enter"&&method==="phone"&&<p className="mt-4 text-[11px] leading-5 text-slate-500">This phone option uses Telegram only and does not send paid SMS or WhatsApp messages. Telegram cannot be checked by number from the website; you must open the bot and share your own contact.</p>}

          {phase==="enter"&&method!=="password"&&<p className="mt-6 text-center text-[11px] leading-5 text-slate-500">A new Evechain account is created after the email or phone code is verified. Existing verified accounts are signed in.</p>}

          <div className="mt-8 flex items-start gap-3 border-t border-slate-100 pt-5 text-[11px] leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-slate-400"/><p>Verification codes are time-limited and protected against repeated attempts. Node Agent administrator access remains a separate authentication layer.</p></div>
          <p className="mt-10 text-center text-[10px] leading-5 text-slate-400">Evechain Node Services · Account access</p>
        </div>
      </section>
    </div>
  </main>;
}
