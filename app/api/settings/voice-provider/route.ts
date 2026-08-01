import {
  getVoiceProviderSetting,
  setVoiceProviderSetting,
} from "@/db/settings";
import { isVoiceProvider } from "@/lib/voice-provider";

function jsonNoStore(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { ...init, headers });
}

export async function GET() {
  try {
    return jsonNoStore(await getVoiceProviderSetting());
  } catch (error) {
    return jsonNoStore(
      { error: error instanceof Error ? error.message : "Could not load voice settings." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const payload = (await request.json()) as { provider?: unknown };
    if (!isVoiceProvider(payload.provider)) {
      return jsonNoStore(
        { error: "provider must be either openai or inworld." },
        { status: 400 },
      );
    }
    return jsonNoStore(await setVoiceProviderSetting(payload.provider));
  } catch (error) {
    return jsonNoStore(
      { error: error instanceof Error ? error.message : "Could not save voice settings." },
      { status: 500 },
    );
  }
}
