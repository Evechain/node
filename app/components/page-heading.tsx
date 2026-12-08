import type { ReactNode } from "react";

type PageHeadingProps={
  eyebrow:string;
  title:string;
  description:string;
  children?:ReactNode;
};

export default function PageHeading({eyebrow,title,description,children}:PageHeadingProps){
  return (
    <header className="mb-9 flex flex-col gap-5 border-b border-slate-200 pb-8 md:mb-11 md:flex-row md:items-end md:justify-between">
      <div className="max-w-3xl">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-700">{eyebrow}</p>
        <h1 className="text-4xl font-semibold tracking-[-0.05em] text-slate-950 sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600">{description}</p>
      </div>
      {children ? <div className="shrink-0">{children}</div> : null}
    </header>
  );
}
