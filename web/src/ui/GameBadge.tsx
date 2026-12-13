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
export function CreatorBadge() {
  return (
    <img
      className="role-badge-img"
      src="/badges/v-badge.png"
      alt=""
      title="Content Creator"
      aria-label="Content Creator"
      width={22}
      height={22}
    />
  );
}

/** Crown PRO — roster / esports only. Never for guild-only. */
export function ProBadge() {
  return (
    <img
      className="role-badge-img"
      src="/badges/pro-badge.png"
      alt=""
      title="Esports Pro"
      aria-label="Esports Pro"
      width={22}
      height={22}
    />
  );
}
