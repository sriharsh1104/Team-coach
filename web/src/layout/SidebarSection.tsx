import { useEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  id: string;
  label: string;
  /** Match mobile: Arena/Guild start collapsed; Organization starts open. */
  collapsedByDefault?: boolean;
  /** True when the current route lives under this section — auto-expand once. */
  pathActive?: boolean;
  /** Top border like the old `.sidebar-split`. */
  split?: boolean;
  children: ReactNode;
};

/**
 * Collapsible sidebar block — same idea as mobile SideDrawer sections.
 * Built with native `<details>` so keyboard / AT get a real disclosure.
 * Manual collapse while on a section route is respected (not forced open).
 */
export function SidebarSection({
  id,
  label,
  collapsedByDefault = true,
  pathActive = false,
  split = false,
  children,
}: Props) {
  const [open, setOpen] = useState(() => !collapsedByDefault || pathActive);
  /** User closed it while still on a route in this section — don't auto-reopen. */
  const userCollapsedRef = useRef(false);
  const wasPathActive = useRef(pathActive);

  useEffect(() => {
    if (pathActive && !wasPathActive.current) {
      // Navigated into this section — expand unless they just collapsed it.
      if (!userCollapsedRef.current) setOpen(true);
    }
    if (!pathActive) {
      userCollapsedRef.current = false;
    }
    wasPathActive.current = pathActive;
  }, [pathActive]);

  return (
    <details
      className={`sidebar-section${split ? ' is-split' : ''}`}
      open={open}
      onToggle={(e) => {
        const next = (e.currentTarget as HTMLDetailsElement).open;
        setOpen(next);
        if (!next && pathActive) userCollapsedRef.current = true;
        if (next) userCollapsedRef.current = false;
      }}
    >
      <summary
        className="sidebar-section-summary"
        data-section={id}
        aria-label={`${label} section`}
      >
        <span>{label}</span>
        <span className="sidebar-section-chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <div className="sidebar-section-body">{children}</div>
    </details>
  );
}

/** True when `pathname` matches any of the section's destinations. */
export function pathMatchesSection(
  pathname: string,
  search: string,
  items: Array<{ to: string; end?: boolean }>,
): boolean {
  return items.some((item) => {
    const [path, query] = item.to.split('?');
    if (query) {
      return pathname === path && search.includes(query);
    }
    if (item.end) {
      return pathname === path;
    }
    return pathname === path || pathname.startsWith(`${path}/`);
  });
}
