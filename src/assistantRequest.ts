/**
 * Contract of the internal assistant API (/api/assistant/*), shared by the
 * browser client and the Cloudflare Pages Function. The server never trusts
 * the browser: every request is re-validated here before any provider call.
 */
import { COUNTER_FIELDS } from "./counterChatProposal";
import type { CounterParameters } from "./furnitureEngine";

export const MAX_ASSISTANT_PHOTOS = 6;
/** Base64 length limit per photo (~3 MB of image data). */
export const MAX_PHOTO_BASE64_LENGTH = 4_000_000;
export const MAX_ASSISTANT_MESSAGE = 2000;
export const MAX_CHAT_HISTORY = 10;
export const MAX_SURVEY_CONTEXT_RECORDS = 100;
export const ASSISTANT_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AssistantPhotoType = (typeof ASSISTANT_PHOTO_TYPES)[number];

export interface AssistantPhoto {
  id: string;
  mediaType: AssistantPhotoType;
  base64: string;
}

export interface SurveyContextRecord {
  id: string;
  kind: "measurement" | "observation" | "pending-item" | "constraint";
  text: string;
}

export interface SurveyAssistantRequest {
  kind: "survey";
  projectId: string;
  baseRevisionId: string;
  note: string;
  photos: AssistantPhoto[];
  photoConsentConfirmed: boolean;
  context: SurveyContextRecord[];
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ChatAssistantRequest {
  kind: "chat";
  projectId: string;
  baseRevisionId: string;
  message: string;
  parameters: CounterParameters;
  history: ChatTurn[];
}

export type AssistantRequest = SurveyAssistantRequest | ChatAssistantRequest;

export type AssistantErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "invalid-request"
  | "consent-required"
  | "limit-reached"
  | "refused"
  | "invalid-output"
  | "provider-unavailable"
  | "not-configured";

export type AssistantResponse =
  | { status: "ok"; proposal: unknown }
  | { status: "error"; code: AssistantErrorCode; message: string };

export interface AssistantRequestIssue {
  path: string;
  message: string;
}

export type AssistantRequestParseResult =
  | { status: "valid"; request: AssistantRequest }
  | { status: "invalid"; code: "invalid-request" | "consent-required"; issues: AssistantRequestIssue[] };

const ID = /^[A-Za-z0-9][A-Za-z0-9_:.-]{0,127}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function id(issues: AssistantRequestIssue[], path: string, value: unknown): string {
  if (typeof value !== "string" || !ID.test(value)) {
    issues.push({ path, message: "Identificador inválido." });
    return "";
  }
  return value;
}

function text(issues: AssistantRequestIssue[], path: string, value: unknown, max: number, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.trim().length === 0)) {
    issues.push({ path, message: "Informe um texto." });
    return "";
  }
  if (value.length > max) issues.push({ path, message: `Use no máximo ${max} caracteres.` });
  return value.trim();
}

/** Validates an untrusted request body. Photos without client consent are refused. */
export function parseAssistantRequest(raw: unknown): AssistantRequestParseResult {
  const issues: AssistantRequestIssue[] = [];
  if (!isRecord(raw)) return { status: "invalid", code: "invalid-request", issues: [{ path: "", message: "Envie um objeto JSON." }] };
  const projectId = id(issues, "projectId", raw.projectId);
  const baseRevisionId = id(issues, "baseRevisionId", raw.baseRevisionId);

  if (raw.kind === "survey") {
    const note = text(issues, "note", raw.note ?? "", MAX_ASSISTANT_MESSAGE, true);
    const photos: AssistantPhoto[] = [];
    if (!Array.isArray(raw.photos) || raw.photos.length === 0) {
      issues.push({ path: "photos", message: "Envie ao menos uma foto." });
    } else if (raw.photos.length > MAX_ASSISTANT_PHOTOS) {
      issues.push({ path: "photos", message: `Envie no máximo ${MAX_ASSISTANT_PHOTOS} fotos.` });
    } else {
      for (const [index, photo] of raw.photos.entries()) {
        const path = `photos[${index}]`;
        if (!isRecord(photo)) {
          issues.push({ path, message: "Foto inválida." });
          continue;
        }
        const mediaType = photo.mediaType;
        if (typeof mediaType !== "string" || !(ASSISTANT_PHOTO_TYPES as readonly string[]).includes(mediaType)) {
          issues.push({ path: `${path}.mediaType`, message: "Use JPEG, PNG ou WebP." });
        }
        const base64 = photo.base64;
        if (typeof base64 !== "string" || base64.length === 0 || !BASE64.test(base64)) {
          issues.push({ path: `${path}.base64`, message: "Conteúdo da foto inválido." });
        } else if (base64.length > MAX_PHOTO_BASE64_LENGTH) {
          issues.push({ path: `${path}.base64`, message: "Foto grande demais; reduza antes de enviar." });
        }
        photos.push({
          id: id(issues, `${path}.id`, photo.id),
          mediaType: mediaType as AssistantPhotoType,
          base64: typeof base64 === "string" ? base64 : "",
        });
      }
    }
    const context: SurveyContextRecord[] = [];
    if (raw.context !== undefined) {
      if (!Array.isArray(raw.context) || raw.context.length > MAX_SURVEY_CONTEXT_RECORDS) {
        issues.push({ path: "context", message: "Contexto inválido." });
      } else {
        for (const [index, record] of raw.context.entries()) {
          const path = `context[${index}]`;
          const kinds = ["measurement", "observation", "pending-item", "constraint"];
          if (!isRecord(record) || typeof record.kind !== "string" || !kinds.includes(record.kind)) {
            issues.push({ path, message: "Registro de contexto inválido." });
            continue;
          }
          context.push({
            id: id(issues, `${path}.id`, record.id),
            kind: record.kind as SurveyContextRecord["kind"],
            text: text(issues, `${path}.text`, record.text, 500),
          });
        }
      }
    }
    if (issues.length > 0) return { status: "invalid", code: "invalid-request", issues };
    if (raw.photoConsentConfirmed !== true) {
      return {
        status: "invalid",
        code: "consent-required",
        issues: [{ path: "photoConsentConfirmed", message: "Confirme que o cliente autorizou o envio das fotos para análise por IA." }],
      };
    }
    return {
      status: "valid",
      request: { kind: "survey", projectId, baseRevisionId, note, photos, photoConsentConfirmed: true, context },
    };
  }

  if (raw.kind === "chat") {
    const message = text(issues, "message", raw.message, MAX_ASSISTANT_MESSAGE);
    const parameters = {} as CounterParameters;
    if (!isRecord(raw.parameters)) {
      issues.push({ path: "parameters", message: "Informe os parâmetros do balcão." });
    } else {
      for (const field of COUNTER_FIELDS) {
        const value = raw.parameters[field];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          issues.push({ path: `parameters.${field}`, message: "Informe um número." });
        }
        parameters[field] = typeof value === "number" ? value : Number.NaN;
      }
    }
    const history: ChatTurn[] = [];
    if (raw.history !== undefined) {
      if (!Array.isArray(raw.history) || raw.history.length > MAX_CHAT_HISTORY) {
        issues.push({ path: "history", message: `Envie no máximo ${MAX_CHAT_HISTORY} mensagens anteriores.` });
      } else {
        for (const [index, turn] of raw.history.entries()) {
          if (!isRecord(turn) || (turn.role !== "user" && turn.role !== "assistant")) {
            issues.push({ path: `history[${index}]`, message: "Mensagem inválida." });
            continue;
          }
          history.push({ role: turn.role, text: text(issues, `history[${index}].text`, turn.text, MAX_ASSISTANT_MESSAGE) });
        }
      }
    }
    if (issues.length > 0) return { status: "invalid", code: "invalid-request", issues };
    return { status: "valid", request: { kind: "chat", projectId, baseRevisionId, message, parameters, history } };
  }

  return { status: "invalid", code: "invalid-request", issues: [{ path: "kind", message: "Tipo de pedido desconhecido." }] };
}
