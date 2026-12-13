/**
 * Placeholder rows while a list loads from the API.
 * Same footprint as real `.list-row` / announcement rows so content does not jump.
 */
export function ListSkeleton({
  rows = 6,
  variant = 'row',
}: {
  rows?: number;
  /** `row` = avatar + two lines (chats, members, CC). `feed` = taller post cards. */
  variant?: 'row' | 'feed';
}) {
  return (
    <div
      className={`skeleton-list skeleton-list--${variant}`}
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      {Array.from({ length: rows }, (_, i) =>
        variant === 'feed' ? (
          <div key={i} className="skeleton-feed" aria-hidden="true">
            <div className="skeleton-feed-title" />
            <div className="skeleton-feed-line" />
            <div className="skeleton-feed-line skeleton-feed-line--short" />
          </div>
        ) : (
          <div key={i} className="skeleton-person" aria-hidden="true">
            <span className="skeleton-avatar" />
            <span className="skeleton-copy">
              <span className="skeleton-line skeleton-line--title" />
              <span className="skeleton-line skeleton-line--sub" />
            </span>
          </div>
        ),
      )}
    </div>
  );
}
