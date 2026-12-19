import { ConfigService } from '@nestjs/config';
import { MailerService } from './mailer.service';

describe('MailerService', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '',
    });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function buildService() {
    const config = {
      get: (key: string) => {
        if (key === 'RESEND_API_KEY') return 're_test';
        if (key === 'RESEND_FROM_EMAIL') return 'Sacred Esports <noreply@example.com>';
        if (key === 'WEB_PUBLIC_URL') return 'https://sacredesports.com';
        return undefined;
      },
    };
    return new MailerService(config as unknown as ConfigService);
  }

  it('embeds the Sacred logo as a CID attachment instead of a remote image', async () => {
    const mailer = buildService();
    await mailer.sendTryoutReceived('asha@example.com', 'Asha Rao');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(
      (fetchMock.mock.calls[0][1] as RequestInit).body as string,
    ) as {
      html: string;
      attachments?: Array<{
        filename: string;
        content_id: string;
        content_type: string;
        content: string;
      }>;
    };

    expect(payload.html).toContain('src="cid:sacred-logo"');
    expect(payload.html).not.toContain('sacred-logo-transparent.png');
    expect(payload.html).not.toContain('https://sacredesports.com/');
    expect(payload.attachments).toHaveLength(1);
    expect(payload.attachments?.[0]).toMatchObject({
      filename: 'sacred-logo.png',
      content_id: 'sacred-logo',
      content_type: 'image/png',
    });
    expect(payload.attachments?.[0].content.length).toBeGreaterThan(100);
  });
});
