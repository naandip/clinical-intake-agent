import { env } from "cloudflare:workers";
import { ensureDatabase } from "./patients";
import {
  DEFAULT_VOICE_PROVIDER,
  isVoiceProvider,
  type VoiceProvider,
} from "../lib/voice-provider";

type SettingRow = {
  value: string;
  updated_at: string;
};

function getD1(): D1Database {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database) throw new Error("The application settings database is not available.");
  return database;
}

export async function getVoiceProviderSetting() {
  await ensureDatabase();
  const row = await getD1()
    .prepare("SELECT value, updated_at FROM app_settings WHERE key = ?")
    .bind("voice_provider")
    .first<SettingRow>();

  return {
    provider: isVoiceProvider(row?.value) ? row.value : DEFAULT_VOICE_PROVIDER,
    updatedAt: row?.updated_at ?? null,
  };
}

export async function setVoiceProviderSetting(provider: VoiceProvider) {
  await ensureDatabase();
  await getD1()
    .prepare(`INSERT INTO app_settings (key, value, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = CURRENT_TIMESTAMP`)
    .bind("voice_provider", provider)
    .run();

  return getVoiceProviderSetting();
}
