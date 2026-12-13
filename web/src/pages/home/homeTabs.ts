export type HomeTabId =
  | 'home'
  | 'tournaments'
  | 'players'
  | 'guild';

// `/guild` is the authenticated Guild Space (App.tsx). Public Guild marketing
// tab uses `/signin` so the two don't collide. Sign-in UI lives on Home (`/`).
export const TAB_PATHS: Record<HomeTabId, string> = {
  home: '/',
  tournaments: '/tournaments',
  players: '/roster',
  guild: '/signin',
};

export const HOME_TABS: Array<{ id: HomeTabId; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tournaments', label: 'What We Provide' },
  { id: 'players', label: 'Roster' },
  { id: 'guild', label: 'Guild' },
];

export function pathToTab(pathname: string): HomeTabId {
  const match = HOME_TABS.find((t) => TAB_PATHS[t.id] === pathname);
  return match ? match.id : 'home';
}
