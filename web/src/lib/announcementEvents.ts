/**
 * Fired once the Announcements page has cleared the unread count, so the shell
 * can follow. Lives here (not in the page) so the always-loaded shell does not
 * pull the whole lazy-loaded Announcements page into the main bundle.
 */
export const ANNOUNCEMENTS_READ_EVENT = 'announcements:read';
