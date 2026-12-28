/** How section navigation is shown on the signed-in shell. */
export type SectionLayoutId = 'rail' | 'drawer';

export const SECTION_LAYOUT_STORAGE_KEY = 'team-coach.sectionLayout';

export const SECTION_LAYOUT_OPTIONS: Array<{
  id: SectionLayoutId;
  label: string;
  detail: string;
}> = [
  {
    id: 'rail',
    label: 'Icon Rail',
    detail: 'Icons stay on the left. Tap one to open its sections.',
  },
  {
    id: 'drawer',
    label: 'Classic Sidebar',
    detail: 'Hamburger opens the word list, same as before.',
  },
];

export function parseSectionLayout(raw: string | null): SectionLayoutId | null {
  if (raw === 'rail' || raw === 'drawer') return raw;
  return null;
}

/** Icon Rail is the default so the sidebar does not have to be opened. */
export const DEFAULT_SECTION_LAYOUT: SectionLayoutId = 'rail';

/** Left icon column width — keep in sync with SectionIconRail hit targets. */
export const SECTION_RAIL_WIDTH = 60;
