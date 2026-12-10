/**
 * Provider- and platform-agnostic core of /api/assistant/*.
 *
 * Order of checks: bearer token -> Supabase user -> internal profile ->
 * request contract (incl. photo consent) -> monthly limit -> provider ->
 * strict parse of the provider output. Every provider call is recorded in
 * ai_usage_events (usage and outcome only, never content).
 */
import { parseAssistantRequest, type AssistantErrorCode, type AssistantRequest } from "../../src/assistantRequest";
import {
  COUNTER_CHAT_FORMAT,
  COUNTER_CHAT_VERSION,
  parseCounterChatProposal,
} from "../../src/counterChatProposal";
import {
  SURVEY_PROPOSAL_FORMAT,
  SURVEY_PROPOSAL_VERSION,
  parseSurveyProposal,
} from "../../src/surveyProposal";

export interface UsageRecord {
  projectRef: string;
  kind: AssistantRequest["kind"];
  model: string;
  status: "ok" | "refused" | "invalid-output" | "error" | "limit";
  inputTokens: number;
  outputTokens: number;
  costUsdEstimate: number;
  photoCount: number;
  photoConsentConfirmed: boolean;
}

/** Supabase access performed with the caller's own JWT (RLS applies). */
export interface UserGateway {
  getUserId(): Promise<string | null>;
  isInternalUser(): Promise<boolean>;
  monthTotalUsd(): Promise<number>;
  recordUsage(record: UsageRecord): Promise<void>;
}

export interface ProviderUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsdEstimate: number;
}

export type ProviderResult =
  | ({ status: "ok"; output: unknown } & ProviderUsage)
  | ({ status: "refused" } & ProviderUsage)
  | ({ status: "invalid-output" } & ProviderUsage)
  | { status: "unavailable"; reason: "rate-limited" | "not-configured" | "error" };

export interface AssistantProvider {
  readonly providerName: string;
  readonly model: string;
  run(request: AssistantRequest): Promise<ProviderResult>;
}

export interface AssistantDeps {
  createGateway(accessToken: string): UserGateway;
  provider: AssistantProvider | null;
  monthlyLimitUsd: number;
}

const MAX_BODY_BYTES = 30_000_000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function error(status: number, code: AssistantErrorCode, message: string): Response {
  return json(status, { status: "error", code, message });
}

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/.exec(header.trim());
  return match ? match[1] : null;
}

export async function handleAssistantRequest(
  request: Request,
  expectedKind: AssistantRequest["kind"],
  deps: AssistantDeps,
): Promise<Response> {
  if (request.method !== "POST") return error(405, "invalid-request", "Use POST.");

  const token = bearer(request);
  if (!token) return error(401, "unauthenticated", "Faça login para usar o assistente.");
  const gateway = deps.createGateway(token);
  const userId = await gateway.getUserId().catch(() => null);
  if (!userId) return error(401, "unauthenticated", "Sessão inválida ou expirada. Faça login novamente.");
  const internal = await gateway.isInternalUser().catch(() => false);
  if (!internal) return error(403, "forbidden", "Seu usuário ainda não tem perfil interno liberado.");

  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY_BYTES) return error(413, "invalid-request", "Pedido grande demais.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "invalid-request", "Envie um JSON válido.");
  }
  const parsed = parseAssistantRequest(body);
  if (parsed.status === "invalid") {
    const message = parsed.issues.map(issue => issue.message).join(" ");
    return error(parsed.code === "consent-required" ? 403 : 400, parsed.code, message);
  }
  const assistantRequest = parsed.request;
  if (assistantRequest.kind !== expectedKind) return error(400, "invalid-request", "Tipo de pedido incorreto para esta rota.");

  const provider = deps.provider;
  if (!provider) return error(503, "not-configured", "O assistente não está configurado neste ambiente.");

  const photoCount = assistantRequest.kind === "survey" ? assistantRequest.photos.length : 0;
  const base = {
    projectRef: assistantRequest.projectId,
    kind: assistantRequest.kind,
    photoCount,
    photoConsentConfirmed: assistantRequest.kind === "survey" && assistantRequest.photoConsentConfirmed,
  };

  let spent: number;
  try {
    spent = await gateway.monthTotalUsd();
  } catch {
    return error(503, "provider-unavailable", "Não foi possível conferir o limite de uso. Tente mais tarde.");
  }
  if (!(deps.monthlyLimitUsd > 0) || spent >= deps.monthlyLimitUsd) {
    await gateway.recordUsage({
      ...base, model: provider.model, status: "limit", inputTokens: 0, outputTokens: 0, costUsdEstimate: 0,
    }).catch(() => undefined);
    return error(429, "limit-reached", "O limite mensal de uso do assistente foi atingido.");
  }

  const result = await provider.run(assistantRequest);
  if (result.status === "unavailable") {
    if (result.reason === "not-configured") return error(503, "not-configured", "O assistente não está configurado neste ambiente.");
    return error(503, "provider-unavailable", "O assistente está indisponível agora. O projeto continua funcionando sem ele.");
  }

  const usage = {
    model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens,
    costUsdEstimate: result.costUsdEstimate,
  };
  if (result.status !== "ok") {
    await gateway.recordUsage({ ...base, ...usage, status: result.status }).catch(() => undefined);
    return result.status === "refused"
      ? error(422, "refused", "O assistente não pôde responder a este pedido.")
      : error(502, "invalid-output", "O assistente devolveu uma resposta fora do formato. Tente de novo.");
  }

  const source = { kind: "assistant" as const, provider: provider.providerName, model: result.model };
  const output = typeof result.output === "object" && result.output !== null ? result.output : {};
  const proposalResult = assistantRequest.kind === "survey"
    ? parseSurveyProposal({
        ...output,
        format: SURVEY_PROPOSAL_FORMAT, formatVersion: SURVEY_PROPOSAL_VERSION,
        baseRevisionId: assistantRequest.baseRevisionId, source,
      })
    : parseCounterChatProposal({
        ...output,
        format: COUNTER_CHAT_FORMAT, formatVersion: COUNTER_CHAT_VERSION,
        baseRevisionId: assistantRequest.baseRevisionId, source,
      });

  if (proposalResult.status === "invalid") {
    await gateway.recordUsage({ ...base, ...usage, status: "invalid-output" }).catch(() => undefined);
    return error(502, "invalid-output", "O assistente não encontrou nada utilizável para propor. Tente outra foto ou descrição.");
  }
  await gateway.recordUsage({ ...base, ...usage, status: "ok" }).catch(() => undefined);
  const proposal = "batch" in proposalResult ? proposalResult.batch : proposalResult.proposal;
  return json(200, { status: "ok", proposal });
}
