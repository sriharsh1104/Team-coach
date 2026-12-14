/** Compact game letter badge for Content Creators. Free Fire → V (afar).
 *  Creator hexagon V + esports PRO are image badges (`CreatorBadge` / `ProBadge`).
 */

const META: Record<
  string,
  { letter: string; label: string; tone: string }
> = {
  FREE_FIRE: { letter: 'V', label: 'Free Fire', tone: 'ff' },
  BGMI: { letter: 'B', label: 'BGMI', tone: 'bgmi' },
  MOBILE_LEGENDS: { letter: 'M', label: 'Mobile Legends', tone: 'ml' },
  LOL: { letter: 'L', label: 'League of Legends', tone: 'lol' },
};

function metaFor(game: string) {
  const known = META[game];
  if (known) return known;
  const letter = (game.trim().charAt(0) || '?').toUpperCase();
  return { letter, label: game, tone: 'other' };
}

export function GameBadge({ game }: { game: string }) {
  const { letter, label, tone } = metaFor(game);
  return (
    <span
      className={`game-badge game-badge--${tone}`}
      title={label}
      aria-label={label}
    >
      {letter}
    </span>
  );
}

export function GameBadgeRow({ games }: { games: string[] }) {
  if (!games.length) {
    return (
      <span className="game-badge game-badge--all" title="All games" aria-label="All games">
        ★
      </span>
    );
  }
  return (
    <span className="game-badge-row">
      {games.map((g) => (
        <GameBadge key={g} game={g} />
      ))}
    </span>
  );
}

/** Hexagon V — content creator mark. */
export function CreatorBadge({ compact = false }: { compact?: boolean }) {
  const size = compact ? 16 : 22;
  return (
    <img
      className={`role-badge-img${compact ? ' role-badge-img--sm' : ''}`}
      src="/badges/v-badge.png"
      alt=""
      title="Content Creator"
      aria-label="Content Creator"
      width={size}
      height={size}
    />
  );
}

/** Crown PRO — roster / esports only. Never for guild-only. */
export function ProBadge({ compact = false }: { compact?: boolean }) {
  const size = compact ? 16 : 22;
  return (
    <img
      className={`role-badge-img${compact ? ' role-badge-img--sm' : ''}`}
      src="/badges/pro-badge.png"
      alt=""
      title="Esports Pro"
      aria-label="Esports Pro"
      width={size}
      height={size}
    />
  );
}

/** Gold crown — org owner. Separate from the esports PRO image. */
export function OwnerBadge({ compact = false }: { compact?: boolean }) {
  const size = compact ? 16 : 22;
  return (
    <span
      className={`owner-badge${compact ? ' owner-badge--sm' : ''}`}
      title="Owner"
      aria-label="Owner"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.68} height={size * 0.68} aria-hidden="true">
      <path fill="#f5c542" d="M3 7l4.5 5L12 5l4.5 7L21 7l-2 12H5L3 7z" />
    </svg>
    </span>
  );
}

/** People mark — org manager, assigned by the owner. */
export function ManagerBadge({ compact = false }: { compact?: boolean }) {
  const size = compact ? 16 : 22;
  return (
    <span
      className={`staff-badge staff-badge--manager${compact ? ' staff-badge--sm' : ''}`}
      title="Manager"
      aria-label="Manager"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.72} height={size * 0.72} aria-hidden="true" fill="none">
        <path d="M16 19v-1.5a3 3 0 00-3-3H7a3 3 0 00-3 3V19" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />
        <circle cx="10" cy="8" r="3" stroke="#93c5fd" strokeWidth="2" />
        <path d="M20 19v-1.5a3 3 0 00-2.2-2.9M15.5 5.2a3 3 0 010 5.6" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** Pencil mark — org editor, assigned by the owner. */
export function EditorBadge({ compact = false }: { compact?: boolean }) {
  const size = compact ? 16 : 22;
  return (
    <span
      className={`staff-badge staff-badge--editor${compact ? ' staff-badge--sm' : ''}`}
      title="Editor"
      aria-label="Editor"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.7} height={size * 0.7} aria-hidden="true" fill="none">
        <path d="M12 20h8" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" />
        <path d="M16.2 3.8a2 2 0 012.8 2.8L8 17.6 4 18.6l1-4z" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
