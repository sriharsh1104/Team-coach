import { useEffect, useState, type ReactNode } from 'react';

type Props = {
  id: string;
  label: string;
  /** Match mobile: Arena/Guild start collapsed; Organization stays open. */
  collapsedByDefault?: boolean;
  /** True when the current route lives under this section — auto-expand. */
  pathActive?: boolean;
  /** Top border like the old `.sidebar-split`. */
  split?: boolean;
  children: ReactNode;
};

/**
 * Collapsible sidebar block — same idea as mobile SideDrawer sections.
 * Built with native `<details>` so keyboard / AT get a real disclosure.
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

  useEffect(() => {
    if (pathActive) setOpen(true);
  }, [pathActive]);

  return (
    <details
      className={`sidebar-section${split ? ' is-split' : ''}`}
      open={open}
      onToggle={(e) => {
        setOpen((e.currentTarget as HTMLDetailsElement).open);
      }}
    >
      <summary className="sidebar-section-summary" data-section={id}>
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
