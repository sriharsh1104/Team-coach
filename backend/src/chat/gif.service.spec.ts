import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GifService } from './gif.service';

function mockFetchResponse(ok: boolean, body: unknown) {
  return {
    ok,
    json: () => Promise.resolve(body),
  } as Response;
}

describe('GifService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function build(apiKey = 'test-key') {
    const config = {
      get: jest.fn().mockReturnValue(apiKey),
    } as unknown as ConfigService;
    return new GifService(config);
  }

  it('refuses to call Giphy when no API key is configured', async () => {
    const service = build('');
    await expect(service.trending()).rejects.toThrow(ServiceUnavailableException);
  });

  it('maps Giphy results to {id, url, previewUrl, width, height}', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      mockFetchResponse(true, {
        data: [
          {
            id: 'g1',
            images: {
              original: { url: 'https://media.giphy.com/g1/giphy.gif', width: '480', height: '270' },
              fixed_width: { url: 'https://media.giphy.com/g1/200.gif', width: '200', height: '113' },
            },
          },
        ],
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const service = build();

    const gifs = await service.trending();
    expect(gifs).toEqual([
      {
        id: 'g1',
        url: 'https://media.giphy.com/g1/giphy.gif',
        previewUrl: 'https://media.giphy.com/g1/200.gif',
        width: 480,
        height: 270,
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('https://api.giphy.com/v1/gifs/trending?'),
    );
  });

  it('drops a Giphy result missing a usable image url', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      mockFetchResponse(true, { data: [{ id: 'broken', images: {} }] }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const service = build();

    expect(await service.trending()).toEqual([]);
  });

  it('searches with the query, falling back to trending for a blank query', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockFetchResponse(true, { data: [] }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const service = build();

    await service.search('cricket');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/search?'));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=cricket'));

    await service.search('   ');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/trending?'));
  });

  it('surfaces Giphy error responses as ServiceUnavailableException', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      mockFetchResponse(false, { meta: { status: 403, msg: 'Invalid authentication credentials' } }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const service = build();

    await expect(service.trending()).rejects.toThrow('Invalid authentication credentials');
  });
});
