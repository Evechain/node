export default function SectionHeading({ eyebrow, title, description }) {
  return (
    <div className="mb-7 max-w-2xl">
      <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-700">{eyebrow}</p>
      <h2 className="text-3xl font-semibold tracking-[-0.04em] text-slate-950 sm:text-4xl">{title}</h2>
      {description ? <p className="mt-3 text-base leading-7 text-slate-600">{description}</p> : null}
    </div>
  );
}
