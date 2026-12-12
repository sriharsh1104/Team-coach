export type GuildAchievementHighlight = {
  id: string;
  name: string;
  standing: string;
  dateLabel: string;
};

/** Public marketing highlights for the Guild landing tab. */
export const GUILD_ACHIEVEMENTS: GuildAchievementHighlight[] = [
  {
    id: 'a1',
    name: 'Sacred Invitational',
    standing: 'Champions',
    dateLabel: '2025',
  },
  {
    id: 'a2',
    name: 'FFWS Circuit Qualifiers',
    standing: 'Top 4',
    dateLabel: '2025',
  },
  {
    id: 'a3',
    name: 'Community Scrim League',
    standing: '1st Place',
    dateLabel: '2024',
  },
];
