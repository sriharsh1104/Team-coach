/** Compact game letter badge — mirrors mobile org-chat F/B tags. */

const META: Record<
  string,
  { letter: string; label: string; tone: string }
> = {
  FREE_FIRE: { letter: 'F', label: 'Free Fire', tone: 'ff' },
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
