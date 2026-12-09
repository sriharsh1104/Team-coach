import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type GifResult = {
  id: string;
  /** Full-size GIF to actually send in the message. */
  url: string;
  /** Smaller rendition for the picker grid. */
  previewUrl: string;
  width: number;
  height: number;
};

const GIPHY_BASE = 'https://api.giphy.com/v1/gifs';
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 50;

type GiphyImage = { url?: string; width?: string; height?: string };
type GiphyGif = {
  id: string;
  images?: { original?: GiphyImage; fixed_width?: GiphyImage };
};
type GiphyResponse = {
  data?: GiphyGif[];
  meta?: { status?: number; msg?: string };
};

@Injectable()
export class GifService {
  constructor(private readonly config: ConfigService) {}

  private apiKey(): string {
    return this.config.get<string>('GIPHY_API_KEY')?.trim() || '';
  }

  trending(limit = DEFAULT_LIMIT): Promise<GifResult[]> {
    return this.fetchGifs(`${GIPHY_BASE}/trending`, { limit: this.clampLimit(limit) });
  }

  search(query: string, limit = DEFAULT_LIMIT): Promise<GifResult[]> {
    const q = query.trim();
    if (!q) return this.trending(limit);
    return this.fetchGifs(`${GIPHY_BASE}/search`, { q, limit: this.clampLimit(limit) });
  }

  private clampLimit(limit: number): string {
    return String(Math.min(Math.max(1, limit), MAX_LIMIT));
  }

  private async fetchGifs(
    url: string,
    params: Record<string, string>,
  ): Promise<GifResult[]> {
    const key = this.apiKey();
    if (!key) {
      throw new ServiceUnavailableException(
        'GIFs are not configured (GIPHY_API_KEY)',
      );
    }
    const qs = new URLSearchParams({ api_key: key, rating: 'pg-13', ...params });
    const res = await fetch(`${url}?${qs}`);
    const body = (await res.json()) as GiphyResponse;
    if (!res.ok) {
      throw new ServiceUnavailableException(
        body?.meta?.msg || 'Could not reach GIF search',
      );
    }
    return (body.data ?? [])
      .map((gif): GifResult | null => {
        const original = gif.images?.original;
        const preview = gif.images?.fixed_width ?? original;
        if (!original?.url || !preview?.url) return null;
        return {
          id: gif.id,
          url: original.url,
          previewUrl: preview.url,
          width: Number(original.width) || 0,
          height: Number(original.height) || 0,
        };
      })
      .filter((gif): gif is GifResult => gif !== null);
  }
}
