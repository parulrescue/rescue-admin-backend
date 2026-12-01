import type { FastifyRequest } from "fastify";
import { uploadMultipleFiles, UploadError, deleteFile } from "../../middleware/fileUpload";
import { success, error } from "../../shared/http/response";
import { HttpStatus } from "../../shared/http/status";
import { getSetting, setSetting, SETTING_KEYS } from "./store";

const SETTINGS_SUBDIR = "settings";

async function logoPayload() {
  const { value, updatedAt } = await getSetting(SETTING_KEYS.LOGO_URL);
  return { logo_url: value, updated_at: updatedAt };
}

export async function getSettings(_req: FastifyRequest) {
  return success("Settings fetched", await logoPayload());
}

export async function updateLogo(req: FastifyRequest) {
  const ct = String(req.headers["content-type"] || "").toLowerCase();
  if (!ct.includes("multipart/form-data")) {
    return error(HttpStatus.BAD_REQUEST, "Logo must be sent as multipart/form-data");
  }

  let uploadedUrl: string | undefined;
  try {
    const { files } = await uploadMultipleFiles(req, {
      subDir: SETTINGS_SUBDIR,
      prefix: "logo",
      allowedMimes: ["image/jpeg", "image/png", "image/webp"],
      maxSize: 5 * 1024 * 1024,
      maxFiles: 1,
    });
    uploadedUrl = files[0]?.url;
  } catch (err) {
    if (err instanceof UploadError) return error(err.statusCode, err.message);
    throw err;
  }

  if (!uploadedUrl) return error(HttpStatus.BAD_REQUEST, "No logo file uploaded");

  const previous = await getSetting(SETTING_KEYS.LOGO_URL);
  await setSetting(SETTING_KEYS.LOGO_URL, uploadedUrl);
  if (previous.value) {
    try { deleteFile(previous.value); } catch { }
  }

  return success("Logo updated", await logoPayload());
}

export async function resetLogo(_req: FastifyRequest) {
  const previous = await getSetting(SETTING_KEYS.LOGO_URL);
  await setSetting(SETTING_KEYS.LOGO_URL, null);
  if (previous.value) {
    try { deleteFile(previous.value); } catch { }
  }

  return success("Logo reset to default", await logoPayload());
}

