import { ChessBoardThemeId, CHESS_BOARD_THEMES } from './chessBoardThemes';

/**
 * Chess board cosmetics unlock from chess wins only (not overall games).
 * Order matches CHESS_BOARD_THEMES: Classic → Walnut → Emerald → Slate.
 */
export const CHESS_THEME_UNLOCK_WINS: Record<ChessBoardThemeId, number> = {
  classic: 25,
  walnut: 50,
  emerald: 75,
  slate: 100,
};

export function chessWinsNeeded(id: ChessBoardThemeId): number {
  return CHESS_THEME_UNLOCK_WINS[id] ?? 25;
}

export function isChessThemeUnlocked(
  id: ChessBoardThemeId,
  chessWins: number,
): boolean {
  return chessWins >= chessWinsNeeded(id);
}

/** Highest unlocked theme, or classic for play before any unlock. */
export function resolvePlayableChessTheme(
  preferred: ChessBoardThemeId,
  chessWins: number,
): ChessBoardThemeId {
  if (isChessThemeUnlocked(preferred, chessWins)) return preferred;
  const unlocked = CHESS_BOARD_THEMES.map((t) => t.id)
    .filter((id) => isChessThemeUnlocked(id, chessWins))
    .reverse();
  return unlocked[0] ?? 'classic';
}

export function chessThemePerkLabel(id: ChessBoardThemeId): string {
  const name = CHESS_BOARD_THEMES.find((t) => t.id === id)?.name ?? id;
  return `${name} board`;
}
