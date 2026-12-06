import { ReactNode } from 'react';

/** Stable outlet wrapper — keeps the shell mounted; only page content swaps. */
export function RouteTransition({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`route-fade${className ? ` ${className}` : ''}`}>
      {children}
    </div>
  );
}
