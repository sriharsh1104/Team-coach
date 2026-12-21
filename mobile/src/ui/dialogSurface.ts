import { ThemeId } from '../theme';

/** Solid dialog fill so content behind a popup cannot show through. */
export function opaqueDialogColor(themeId: ThemeId): string {
  if (themeId === 'white') return '#ffffff';
  if (themeId === 'lavender') return '#f7f2fc';
  return '#17191f';
}
