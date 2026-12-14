/** Who earned which mark, and whether they chose to show it.
 *  `onRoster` is the creator-list signal; `role` is the profile/chat signal.
 *  Missing show* flags mean "show" so older payloads keep the current badges.
 */
export type BadgeVisibility = {
  isContentCreator?: boolean;
  role?: string | null;
  isOwner?: boolean;
  onRoster?: boolean;
  showCreatorBadge?: boolean;
  showProBadge?: boolean;
  showOwnerBadge?: boolean;
  staffRole?: 'MANAGER' | 'EDITOR' | null;
  showManagerBadge?: boolean;
  showEditorBadge?: boolean;
};

export function visibleNameBadges(person: BadgeVisibility) {
  const hasPro =
    person.onRoster != null ? person.onRoster : !!person.role;
  return {
    creator: !!person.isContentCreator && person.showCreatorBadge !== false,
    pro: hasPro && person.showProBadge !== false,
    owner: !!person.isOwner && person.showOwnerBadge !== false,
    manager:
      person.staffRole === 'MANAGER' && person.showManagerBadge !== false,
    editor: person.staffRole === 'EDITOR' && person.showEditorBadge !== false,
  };
}

export function visibleMessageBadges(message: {
  senderIsCreator?: boolean;
  senderRole?: string | null;
  senderIsOwner?: boolean;
  senderShowPro?: boolean;
  senderShowOwner?: boolean;
  senderStaffRole?: 'MANAGER' | 'EDITOR' | null;
}) {
  return {
    creator: !!message.senderIsCreator,
    pro: !!message.senderRole && message.senderShowPro !== false,
    owner: !!message.senderIsOwner && message.senderShowOwner !== false,
    manager: message.senderStaffRole === 'MANAGER',
    editor: message.senderStaffRole === 'EDITOR',
  };
}
