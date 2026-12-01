import { AppSetting } from "../../db/models/settings/app-setting.model";

/** Setting keys — keep in sync between rescue-admin-backend and rescue-backend. */
export const SETTING_KEYS = {
  /** Logo URL for both the admin panel and the user site. Set from the admin panel. */
  LOGO_URL: "admin_logo_url",
} as const;

let tableReady: Promise<unknown> | null = null;

/** Creates the app_settings table on first use if it doesn't exist yet (CREATE TABLE IF NOT EXISTS). */
function ensureTable() {
  if (!tableReady) {
    tableReady = AppSetting.sync().catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}

export async function getSetting(key: string): Promise<{ value: string | null; updatedAt: Date | null }> {
  await ensureTable();
  const row = await AppSetting.findByPk(key);
  return { value: row?.setting_value ?? null, updatedAt: row ? (row.get("updatedAt") as Date) : null };
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  await ensureTable();
  await AppSetting.upsert({ setting_key: key, setting_value: value });
}
