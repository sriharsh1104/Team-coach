import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync, mkdirSync } from 'fs';
import { join, extname } from 'path';
import { Readable } from 'stream';
import { customAlphabet } from 'nanoid';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';

const generateLocalKey = customAlphabet(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  32,
);

// Extension allowlist only — anything not listed here (including .svg/.html,
// which can't end up here anyway since multer-options.ts rejects svg+xml and
// everything non-image/video) falls back to the inert application/octet-stream
// rather than letting a browser sniff the raw bytes and render/execute them.
const LOCAL_MEDIA_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  // Voice notes (expo-av recordings) — Android records .m4a/.aac, iOS .caf/.m4a.
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.caf': 'audio/x-caf',
  '.ogg': 'audio/ogg',
};

/** Extension to fall back to when the upload has none — by actual mimetype, not just resourceType. */
function fallbackExtFor(mimetype: string): string {
  if (mimetype.startsWith('audio/')) {
    if (mimetype.includes('mpeg') || mimetype.includes('mp3')) return '.mp3';
    if (mimetype.includes('wav')) return '.wav';
    if (mimetype.includes('ogg')) return '.ogg';
    return '.m4a';
  }
  return mimetype.startsWith('video/') ? '.mp4' : '.jpg';
}

export function localMediaType(fileKey: string): string {
  return (
    LOCAL_MEDIA_TYPES[extname(fileKey).toLowerCase()] ??
    'application/octet-stream'
  );
}

export type StoredMedia = {
  /** DB fileKey — local filename OR `image:public_id` / `video:public_id`. */
  fileKey: string;
  /** Public HTTPS URL when Cloudinary is on; otherwise null (use signed local route). */
  deliveryUrl: string | null;
  // Cloudinary's own storage concept — it has no separate "audio" resource
  // type, voice notes upload fine as 'video'. The *application*-level media
  // type (IMAGE/VIDEO/AUDIO shown to users) is derived separately from the
  // real mimetype wherever a file is stored (see chat.controller.ts).
  resourceType: 'image' | 'video';
};

/**
 * Local disk (tests / offline) or Cloudinary (when CLOUDINARY_* is set).
 * fileKey stays the single source of truth in MediaPost / chat tokens.
 */
export type CloudinaryDirectUploadSign = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  resourceType: 'image' | 'video';
  type: 'authenticated';
  /** Full Cloudinary upload endpoint for the mobile client. */
  uploadUrl: string;
};

@Injectable()
export class MediaStorageService {
  private readonly logger = new Logger(MediaStorageService.name);
  private readonly uploadDir: string;
  private readonly folder: string;
  private readonly cloudName: string | null;
  private readonly apiKey: string | null;
  private readonly apiSecret: string | null;
  readonly cloudinaryEnabled: boolean;

  constructor(private readonly config: ConfigService) {
    this.uploadDir = join(
      process.cwd(),
      this.config.get<string>('MEDIA_UPLOAD_DIR', 'uploads'),
    );
    if (!existsSync(this.uploadDir)) {
      mkdirSync(this.uploadDir, { recursive: true });
    }

    this.cloudName =
      this.config.get<string>('CLOUDINARY_CLOUD_NAME')?.trim() || null;
    this.apiKey = this.config.get<string>('CLOUDINARY_API_KEY')?.trim() || null;
    this.apiSecret =
      this.config.get<string>('CLOUDINARY_API_SECRET')?.trim() || null;
    this.folder =
      this.config.get<string>('CLOUDINARY_FOLDER')?.trim() || 'team-coach';

    this.cloudinaryEnabled = Boolean(
      this.cloudName && this.apiKey && this.apiSecret,
    );
    if (this.cloudinaryEnabled) {
      cloudinary.config({
        cloud_name: this.cloudName!,
        api_key: this.apiKey!,
        api_secret: this.apiSecret!,
        secure: true,
      });
      this.logger.log(`Cloudinary storage enabled (folder=${this.folder})`);
    } else if (process.env.NODE_ENV === 'production') {
      // Render / most PaaS containers have an ephemeral disk: every chat
      // photo, video, group avatar and profile picture written here is gone
      // the next time the service restarts or spins down — the API then
      // 404s on their URLs and the app shows blank bubbles. Only a VPS with
      // a persistent volume (docker-compose.prod.yml mounts `uploads`) or
      // Cloudinary keeps them.
      this.logger.warn(
        'Cloudinary not configured — uploads go to local disk. On Render/PaaS this disk is EPHEMERAL: media will vanish on restart. Set CLOUDINARY_* or run on a VPS with the uploads volume.',
      );
    } else {
      this.logger.log(
        'Cloudinary not configured — using local MEDIA_UPLOAD_DIR',
      );
    }
  }

  /**
   * Signed params so the phone can POST the file straight to Cloudinary
   * (WhatsApp-style: CDN holds bytes, our API never buffers the upload).
   */
  createDirectUploadSign(
    resourceType: 'image' | 'video' = 'image',
  ): CloudinaryDirectUploadSign | null {
    if (!this.cloudinaryEnabled || !this.cloudName || !this.apiKey) {
      return null;
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = generateLocalKey();
    const paramsToSign = {
      timestamp,
      folder: this.folder,
      public_id: publicId,
      type: 'authenticated' as const,
    };
    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      this.apiSecret!,
    );
    return {
      cloudName: this.cloudName,
      apiKey: this.apiKey,
      timestamp,
      signature,
      folder: this.folder,
      publicId,
      resourceType,
      type: 'authenticated',
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.cloudName}/${resourceType}/upload`,
    };
  }

  /** After a direct client upload — `public_id` from Cloudinary's response. */
  fileKeyFromCloudinaryPublicId(
    publicId: string,
    resourceType: 'image' | 'video',
  ): string {
    return `${resourceType}:${publicId}`;
  }

  isCloudinaryKey(fileKey: string): boolean {
    return fileKey.startsWith('image:') || fileKey.startsWith('video:');
  }

  parseCloudinaryKey(fileKey: string): {
    resourceType: 'image' | 'video';
    publicId: string;
  } {
    const idx = fileKey.indexOf(':');
    const resourceType = fileKey.slice(0, idx) as 'image' | 'video';
    const publicId = fileKey.slice(idx + 1);
    return { resourceType, publicId };
  }

  async storeUploadedFile(file: Express.Multer.File): Promise<StoredMedia> {
    // Audio (voice notes) stores under Cloudinary's 'video' resource type —
    // there is no dedicated audio type in their API, and it handles
    // audio-only files correctly under 'video'.
    const resourceType: 'image' | 'video' = file.mimetype.startsWith('image/')
      ? 'image'
      : 'video';
    const bytes = file.buffer?.length ?? file.size ?? 0;
    this.logger.log(
      `[media] store start type=${resourceType} mime=${file.mimetype} bytes=${bytes} name=${file.originalname || 'n/a'} via=${this.cloudinaryEnabled ? 'cloudinary' : 'local'}`,
    );

    const stored = this.cloudinaryEnabled
      ? await this.uploadToCloudinary(file, resourceType)
      : await this.saveLocal(file, resourceType);

    this.logger.log(
      `[media] store ok fileKey=${stored.fileKey} type=${stored.resourceType}`,
    );
    return stored;
  }

  /** Absolute path for local keys only. */
  localFilePath(fileKey: string): string {
    return join(this.uploadDir, fileKey);
  }

  /**
   * Signed Cloudinary URL for server-side fetch only. Never send this to
   * clients — the browser should load files through our own /chat/files and
   * /media/files routes so the storage host stays off the address bar.
   */
  buildDeliveryUrl(fileKey: string): string | null {
    if (!this.isCloudinaryKey(fileKey)) return null;
    const { resourceType, publicId } = this.parseCloudinaryKey(fileKey);
    return cloudinary.url(publicId, {
      resource_type: resourceType,
      type: 'authenticated',
      sign_url: true,
      secure: true,
      // 1 hour — the proxy remints this on each download.
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
  }

  /**
   * Stream a stored file to the client from this API host. The signed
   * storage URL is used only on the server.
   */
  async pipeCloudinaryFile(
    fileKey: string,
    res: import('express').Response,
  ): Promise<void> {
    const url = this.buildDeliveryUrl(fileKey);
    if (!url) {
      res.status(404).end();
      return;
    }
    const upstream = await fetch(url);
    if (!upstream.ok || !upstream.body) {
      res.status(404).end();
      return;
    }
    const raw =
      upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ??
      '';
    const contentType = /^(image|video|audio)\//.test(raw)
      ? raw
      : localMediaType(fileKey);
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, max-age=300');
    const len = upstream.headers.get('content-length');
    if (len && /^\d+$/.test(len)) res.setHeader('Content-Length', len);
    Readable.fromWeb(
      upstream.body as import('stream/web').ReadableStream<Uint8Array>,
    ).pipe(res);
  }

  /** Bytes for OCR / processing — works for local + Cloudinary. */
  async readFileBuffer(fileKey: string): Promise<{
    buffer: Buffer;
    mediaType: string;
  }> {
    if (this.isCloudinaryKey(fileKey)) {
      const { resourceType, publicId } = this.parseCloudinaryKey(fileKey);
      const url = cloudinary.url(publicId, {
        resource_type: resourceType,
        type: 'authenticated',
        sign_url: true,
        secure: true,
        expires_at: Math.floor(Date.now() / 1000) + 600,
      });
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(
          `Cloudinary fetch failed (${res.status}) for ${publicId}`,
        );
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      const mediaType =
        res.headers.get('content-type') ||
        (resourceType === 'video' ? 'video/mp4' : 'image/jpeg');
      return { buffer, mediaType };
    }

    const { readFile } = await import('fs/promises');
    const buffer = await readFile(this.localFilePath(fileKey));
    return { buffer, mediaType: localMediaType(fileKey) };
  }

  private async uploadToCloudinary(
    file: Express.Multer.File,
    resourceType: 'image' | 'video',
  ): Promise<StoredMedia> {
    if (!file.buffer?.length) {
      throw new Error('Uploaded file buffer is empty');
    }
    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: this.folder,
          public_id: generateLocalKey(),
          resource_type: resourceType,
          type: 'authenticated',
          overwrite: false,
        },
        (err, uploaded) => {
          if (err || !uploaded)
            reject(err ?? new Error('Cloudinary upload failed'));
          else resolve(uploaded);
        },
      );
      Readable.from(file.buffer).pipe(stream);
    });

    const fileKey = `${resourceType}:${result.public_id}`;
    return {
      fileKey,
      deliveryUrl: this.buildDeliveryUrl(fileKey),
      resourceType,
    };
  }

  private async saveLocal(
    file: Express.Multer.File,
    resourceType: 'image' | 'video',
  ): Promise<StoredMedia> {
    if (!file.buffer?.length) {
      throw new Error('Uploaded file buffer is empty');
    }
    const ext = extname(file.originalname) || fallbackExtFor(file.mimetype);
    const fileKey = `${generateLocalKey()}${ext}`;
    const { writeFile } = await import('fs/promises');
    await writeFile(this.localFilePath(fileKey), file.buffer);
    return { fileKey, deliveryUrl: null, resourceType };
  }

  /**
   * Delete a previously stored file so avatar/group-photo replaces don't
   * leave orphaned objects in Cloudinary / on disk.
   */
  async deleteFile(fileKey: string | null | undefined): Promise<void> {
    if (!fileKey) return;
    try {
      if (this.isCloudinaryKey(fileKey)) {
        const { resourceType, publicId } = this.parseCloudinaryKey(fileKey);
        await cloudinary.uploader.destroy(publicId, {
          resource_type: resourceType,
          type: 'authenticated',
          invalidate: true,
        });
        this.logger.log(`[media] deleted cloudinary ${fileKey}`);
        return;
      }
      const { unlink } = await import('fs/promises');
      await unlink(this.localFilePath(fileKey));
      this.logger.log(`[media] deleted local ${fileKey}`);
    } catch (err) {
      this.logger.warn(
        `[media] delete failed for ${fileKey}: ${(err as Error).message}`,
      );
    }
  }
}
