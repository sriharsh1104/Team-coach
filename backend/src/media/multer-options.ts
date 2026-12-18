import { BadRequestException } from '@nestjs/common';
import { memoryStorage } from 'multer';

const DOC_MIME =
  /^(application\/(pdf|msword|vnd\.|zip|x-zip|octet-stream)|text\/(plain|csv)|application\/vnd\.openxmlformats)/i;

/**
 * Always memory — MediaStorageService writes to Cloudinary or local disk.
 * `allowAudio` opts a route into accepting voice notes too (only chat's
 * general attachment upload does — avatars, group photos and the Media
 * Feed stay image/video only).
 * `allowDocuments` adds PDF / office / zip / plain text for chat FILE shares.
 */
export function mediaFileInterceptorOptions(
  maxBytes: number,
  allowAudio = false,
  allowDocuments = false,
) {
  const pattern = allowAudio ? /^(image|video|audio)\// : /^(image|video)\//;
  return {
    storage: memoryStorage(),
    limits: { fileSize: maxBytes },
    fileFilter: (
      _req: unknown,
      file: Express.Multer.File,
      cb: (error: Error | null, acceptFile: boolean) => void,
    ) => {
      // SVG is excluded even though it matches image/* — it can embed
      // <script>, and would otherwise be stored and served back to other
      // members as a scoreboard screenshot / chat attachment.
      const mime = file.mimetype.toLowerCase();
      const isMedia =
        pattern.test(file.mimetype) && mime !== 'image/svg+xml';
      const isDoc = allowDocuments && DOC_MIME.test(file.mimetype);
      const isAllowed = isMedia || isDoc;
      cb(
        isAllowed
          ? null
          : new BadRequestException(
              allowDocuments
                ? 'Only image, video, audio or document files are allowed'
                : allowAudio
                  ? 'Only image, video or audio files are allowed'
                  : 'Only image or video files are allowed',
            ),
        isAllowed,
      );
    },
  };
}
