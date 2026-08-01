export const VOICE_PROVIDERS = ["openai", "inworld"] as const;

export type VoiceProvider = (typeof VOICE_PROVIDERS)[number];

export const DEFAULT_VOICE_PROVIDER: VoiceProvider = "openai";

export function isVoiceProvider(value: unknown): value is VoiceProvider {
  return typeof value === "string" && VOICE_PROVIDERS.includes(value as VoiceProvider);
}
