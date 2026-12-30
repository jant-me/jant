/**
 * One-shot Upload API Routes
 *
 * `POST /api/upload`: the whole file in one multipart request, answered with
 * the media object. Resumable and large uploads use `/api/uploads`.
 */

import { Hono, type Context } from "hono";
import { msg } from "@lingui/core/macro";
import { z } from "zod";
import type { Bindings } from "../../types.js";
import type { AppVariables } from "../../types/app-context.js";
import { requireAuthApi } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { toApiMedia } from "../../lib/api-media.js";
import { getImageTransformTarget } from "../../lib/heic-conversion.js";
import {
  DomainError,
  ExternalServiceError,
  MediaQuotaExceededError,
  ValidationError,
} from "../../lib/errors.js";
import { requireStorage } from "../../lib/storage.js";
import { getI18n } from "../../i18n/index.js";
import {
  FormFileSchema,
  FormPositiveIntSchema,
  FormTextSchema,
} from "../../lib/schemas.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

export const uploadApiRoutes = new Hono<Env>();

// Require auth for all upload routes
uploadApiRoutes.use("*", requireAuthApi());

const UploadFormSchema = z.object({
  file: FormFileSchema,
  summary: FormTextSchema,
  width: FormPositiveIntSchema,
  height: FormPositiveIntSchema,
  durationSeconds: FormPositiveIntSchema,
  alt: FormTextSchema,
  blurhash: FormTextSchema,
  waveform: FormTextSchema,
  poster: FormFileSchema,
});

function getHostedMediaQuotaExceededText(c: Context<Env>): string {
  return getI18n(c)._(
    msg({
      message:
        "This upload would exceed your shared hosted media limit. Remove files or upgrade storage to continue.",
      comment:
        "@context: Error shown when a hosted upload would exceed the shared account media limit",
    }),
  );
}

// Upload a file
uploadApiRoutes.post("/", validate("form", UploadFormSchema), async (c) => {
  const i18n = getI18n(c);
  const storage = requireStorage(c.var.storage);

  const form = c.req.valid("form");
  const file = form.file;

  if (!file) {
    throw new ValidationError(
      i18n._(
        msg({
          message: "No file selected. Choose a file to upload.",
          comment: "@context: Error when no file was selected for upload",
        }),
      ),
    );
  }

  try {
    const media = await c.var.services.uploads.uploadFile(
      {
        ...form,
        file,
        alt: form.alt?.trim() || undefined,
        blurhash:
          form.blurhash && form.blurhash.length < 200
            ? form.blurhash
            : undefined,
        waveform:
          form.waveform && form.waveform.length < 2000
            ? form.waveform
            : undefined,
      },
      {
        storage,
        storageDriver: c.var.appConfig.storageDriver,
        maxFileSizeMB: c.var.appConfig.uploadMaxFileSize,
        imageTransform: getImageTransformTarget(c.var.appConfig),
      },
    );

    // The same shape `GET /api/media/:id` returns, as for every other create.
    return c.json(toApiMedia(media, c.var.appConfig), 201);
  } catch (err) {
    // The quota error carries the hosted service's own wording; a validation
    // error thrown above passes through; anything else is a failed write.
    if (err instanceof MediaQuotaExceededError) {
      throw new MediaQuotaExceededError(getHostedMediaQuotaExceededText(c));
    }
    if (err instanceof DomainError) throw err;
    // eslint-disable-next-line no-console -- Error logging is intentional
    console.error("Upload error:", err);
    throw new ExternalServiceError(
      i18n._(
        msg({
          message: "Upload didn't go through. Try again in a moment.",
          comment: "@context: Error when file upload fails",
        }),
      ),
    );
  }
});
