/**
 * Browser client for /api/assistant/*. Sends the user's Supabase access token;
 * the organisation's provider key never reaches the browser. Every response
 * is re-parsed with the same contracts the server uses.
 */
import type {
  AssistantErrorCode,
  AssistantPhoto,
  ChatAssistantRequest,
  SurveyAssistantRequest,
} from "./assistantRequest";
import { parseCounterChatProposal, type CounterChatProposal } from "./counterChatProposal";
import { supabase } from "./supabaseClient";
import { parseSurveyProposal, type SurveyProposalBatch } from "./surveyProposal";

export type AssistantCallResult<T> =
  | { status: "ok"; proposal: T }
  | { status: "error"; code: AssistantErrorCode | "network"; message: string };

const TIMEOUT_MS = 150_000;

type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

async function accessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function callAssistant(
  path: "/api/assistant/chat" | "/api/assistant/survey",
  body: ChatAssistantRequest | SurveyAssistantRequest,
  options: { token?: string | null; fetcher?: Fetcher } = {},
): Promise<AssistantCallResult<unknown>> {
  const token = options.token !== undefined ? options.token : await accessToken();
  if (!token) return { status: "error", code: "unauthenticated", message: "Faça login para usar o assistente." };
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetcher(path, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null) as
      | { status?: string; proposal?: unknown; code?: AssistantErrorCode; message?: string }
      | null;
    if (response.ok && payload?.status === "ok") return { status: "ok", proposal: payload.proposal };
    return {
      status: "error",
      code: payload?.code ?? "provider-unavailable",
      message: payload?.message ?? "O assistente está indisponível agora. O projeto continua funcionando sem ele.",
    };
  } catch {
    return { status: "error", code: "network", message: "Sem conexão com o assistente. O projeto continua funcionando sem ele." };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestChatProposal(
  body: ChatAssistantRequest,
  options?: { token?: string | null; fetcher?: Fetcher },
): Promise<AssistantCallResult<CounterChatProposal>> {
  const result = await callAssistant("/api/assistant/chat", body, options);
  if (result.status === "error") return result;
  const parsed = parseCounterChatProposal(result.proposal);
  return parsed.status === "valid"
    ? { status: "ok", proposal: parsed.proposal }
    : { status: "error", code: "invalid-output", message: "A resposta do assistente veio fora do formato." };
}

export async function requestSurveyProposal(
  body: SurveyAssistantRequest,
  options?: { token?: string | null; fetcher?: Fetcher },
): Promise<AssistantCallResult<SurveyProposalBatch>> {
  const result = await callAssistant("/api/assistant/survey", body, options);
  if (result.status === "error") return result;
  const parsed = parseSurveyProposal(result.proposal);
  return parsed.status === "valid"
    ? { status: "ok", proposal: parsed.batch }
    : { status: "error", code: "invalid-output", message: "A resposta do assistente veio fora do formato." };
}

/** Splits a data URL into the API photo shape; returns null for unsupported types. */
export function photoFromDataUrl(id: string, dataUrl: string): AssistantPhoto | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) return null;
  return { id, mediaType: match[1] as AssistantPhoto["mediaType"], base64: match[2] };
}

/** Downscales a photo in the browser (long side <= maxSide) to JPEG before sending. */
export async function downscaleDataUrl(dataUrl: string, maxSide = 1568, quality = 0.85): Promise<string> {
  const image = new Image();
  image.decoding = "async";
  image.src = dataUrl;
  await image.decode();
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}
