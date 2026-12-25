/**
 * Expo wraps the JSON we send in FCM `data.body`. Notification-message
 * pushes unwrap that for JS, but a true data-only payload often arrives as
 * `{ title: "", message: "", body: "{...}" }`. Chat actions (tap, Reply,
 * Mark as read, Mute) look for `channelKey` on the object itself, so they
 * miss it unless the wrapped JSON is merged back in.
 */
export function unwrapPushData(
  data: Record<string, unknown> | undefined | null,
): Record<string, unknown> | undefined {
  if (!data || typeof data !== 'object') return undefined;
  if (typeof data.channelKey === 'string' && data.channelKey.length > 0) {
    return data;
  }

  const body = data.body;
  let parsed: Record<string, unknown> | null = null;
  if (typeof body === 'string' && body.trim().startsWith('{')) {
    try {
      const value = JSON.parse(body) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        parsed = value as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  } else if (body && typeof body === 'object' && !Array.isArray(body)) {
    parsed = body as Record<string, unknown>;
  }

  return parsed ? { ...data, ...parsed } : data;
}
