"use client";

type EvechainLoaderProps = { label?: string; fullScreen?: boolean };

export default function EvechainLoader({ label = "Loading Evechain…", fullScreen = true }: EvechainLoaderProps) {
  return (
    <div className={fullScreen ? "evechain-loading-overlay" : "evechain-loading-inline"} role="status" aria-live="polite" aria-busy="true">
      <div className="evechain-loading-content">
        <span className="evechain-loading-orbit" aria-hidden="true">
          <img src="/evechain-mark.svg" alt="" width="34" height="34"/>
        </span>
        <span className="evechain-loading-label">{label}</span>
      </div>
    </div>
  );
}
