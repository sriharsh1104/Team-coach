type SesLoaderProps = {
  label: string;
  /** Full-viewport overlay (boot/auth). Default stays inside the parent. */
  fullscreen?: boolean;
};

export function SesLoader({ label, fullscreen = false }: SesLoaderProps) {
  return (
    <div
      className={`ses-loader${fullscreen ? ' ses-loader-fullscreen' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <img src="/sacred-logo-transparent.png" alt="" />
    </div>
  );
}
