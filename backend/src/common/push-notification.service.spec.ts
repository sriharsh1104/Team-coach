import {
  PushNotificationService,
  PushMessage,
} from './push-notification.service';

const A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
const C = 'ExponentPushToken[cccccccccccccccccccccc]';

const msg = (to: string): PushMessage => ({ to, title: 't', body: 'b' });

const MIXED_BODY = JSON.stringify({
  errors: [
    {
      code: 'PUSH_TOO_MANY_EXPERIENCE_IDS',
      details: { '@owner-a/app': [A, C], '@owner-b/app': [B] },
    },
  ],
});

function res(status: number, body: string) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response;
}

describe('PushNotificationService', () => {
  let fetchMock: jest.Mock;
  const sentTokens = () =>
    fetchMock.mock.calls.map(([, init]) =>
      (
        JSON.parse((init as RequestInit).body as string) as { to: string }[]
      ).map((m) => m.to),
    );

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('sends one request when all tokens are from the same project', async () => {
    fetchMock.mockResolvedValue(res(200, '{"data":[]}'));
    await new PushNotificationService().send([msg(A), msg(B)]);
    expect(sentTokens()).toEqual([[A, B]]);
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as RequestInit).body as string,
    ) as Array<{ priority?: string }>;
    expect(body[0].priority).toBe('high');
  });

  it('sends Android chat pushes as data-only so Reply actions can attach', async () => {
    fetchMock.mockResolvedValue(res(200, '{"data":[]}'));
    await new PushNotificationService().send([
      {
        to: `${A}~android`,
        title: 'Rhea',
        body: 'gg',
        categoryId: 'chat_reply',
        channelId: 'chat',
        tag: 'chat:org:dm:a:b:u1',
        data: { type: 'chat_unread', channelKey: 'dm:a:b' },
      },
    ]);
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as RequestInit).body as string,
    ) as Array<{
      to: string;
      title?: string;
      body?: string;
      channelId?: string;
      categoryId?: string;
      tag?: string;
      sound?: string;
      _contentAvailable?: boolean;
      data?: {
        title?: string;
        message?: string;
        categoryId?: string;
        channelId?: string;
        tag?: string;
      };
    }>;
    expect(body[0].to).toBe(A);
    expect(body[0].title).toBeUndefined();
    expect(body[0].body).toBeUndefined();
    expect(body[0].channelId).toBeUndefined();
    expect(body[0].categoryId).toBeUndefined();
    expect(body[0].tag).toBeUndefined();
    expect(body[0].sound).toBeUndefined();
    expect(body[0]._contentAvailable).toBe(true);
    expect(body[0].data).toMatchObject({
      title: 'Rhea',
      message: 'gg',
      categoryId: 'chat_reply',
      channelId: 'chat',
      channelKey: 'dm:a:b',
      tag: 'chat:org:dm:a:b:u1',
    });
  });

  it('sends Android incoming calls as data-only so the app can ring full-screen', async () => {
    fetchMock.mockResolvedValue(res(200, '{"data":[]}'));
    const call: Omit<PushMessage, 'to'> = {
      title: 'Riya',
      body: 'Incoming voice call',
      channelId: 'voice',
      collapseId: 'direct-call:a:b',
      androidDataOnly: true,
      data: { type: 'voice_invite', voiceRoom: 'direct', peerId: 'u1' },
    };
    await new PushNotificationService().send([
      { ...call, to: `${A}~android` },
      { ...call, to: `${B}~ios` },
    ]);
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as RequestInit).body as string,
    ) as Array<{
      title?: string;
      data?: Record<string, unknown>;
    }>;
    expect(body[0].title).toBeUndefined();
    expect(body[0].data).toMatchObject({
      type: 'voice_invite',
      voiceRoom: 'direct',
      title: 'Riya',
      message: 'Incoming voice call',
      channelId: 'voice',
      tag: 'direct-call:a:b',
      sound: 'default',
    });
    expect(body[1].title).toBe('Riya');
  });

  it('keeps the visible alert on iOS chat pushes', async () => {
    fetchMock.mockResolvedValue(res(200, '{"data":[]}'));
    await new PushNotificationService().send([
      {
        to: `${A}~ios`,
        title: 'Rhea',
        body: 'gg',
        categoryId: 'chat_reply',
        channelId: 'chat',
        data: { type: 'chat_unread', channelKey: 'dm:a:b' },
      },
    ]);
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as RequestInit).body as string,
    ) as Array<{
      title?: string;
      body?: string;
      categoryId?: string;
    }>;
    expect(body[0].title).toBe('Rhea');
    expect(body[0].body).toBe('gg');
    expect(body[0].categoryId).toBe('chat_reply');
  });

  it('splits a mixed-project request by project so every device still gets its push', async () => {
    fetchMock
      .mockResolvedValueOnce(res(400, MIXED_BODY))
      .mockResolvedValue(res(200, '{"data":[]}'));
    await new PushNotificationService().send([msg(A), msg(B), msg(C)]);
    expect(sentTokens()).toEqual([[A, B, C], [A, C], [B]]);
  });

  it('remembers projects so the next send is grouped up front', async () => {
    fetchMock
      .mockResolvedValueOnce(res(400, MIXED_BODY))
      .mockResolvedValue(res(200, '{"data":[]}'));
    const svc = new PushNotificationService();
    await svc.send([msg(A), msg(B)]);
    fetchMock.mockClear();
    await svc.send([msg(A), msg(B)]);
    expect(sentTokens()).toEqual([[A], [B]]);
  });

  it('falls back to one request per message when the error body is unreadable', async () => {
    fetchMock
      .mockResolvedValueOnce(res(400, 'PUSH_TOO_MANY_EXPERIENCE_IDS not json'))
      .mockResolvedValue(res(200, '{"data":[]}'));
    await new PushNotificationService().send([msg(A), msg(B)]);
    expect(sentTokens()).toEqual([[A, B], [A], [B]]);
  });

  it('still throws for other Expo errors', async () => {
    fetchMock.mockResolvedValue(res(500, 'boom'));
    await expect(new PushNotificationService().send([msg(A)])).rejects.toThrow(
      /500/,
    );
  });

  it('drops DeviceNotRegistered tokens so a dead phone stops receiving later sends', async () => {
    fetchMock
      .mockResolvedValueOnce(
        res(
          200,
          JSON.stringify({
            data: [
              { status: 'ok' },
              {
                status: 'error',
                details: { error: 'DeviceNotRegistered' },
              },
            ],
          }),
        ),
      )
      .mockResolvedValue(res(200, '{"data":[{"status":"ok"}]}'));
    const svc = new PushNotificationService();
    await svc.send([msg(A), msg(B)]);
    fetchMock.mockClear();
    await svc.send([msg(A), msg(B)]);
    expect(sentTokens()).toEqual([[A]]);
  });
});
