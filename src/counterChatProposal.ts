/**
 * Provider-agnostic contract for the project chat assistant.
 *
 * The assistant only PROPOSES changes to the counter parameters; a person
 * accepts or rejects each one and the deterministic engine (validateCounter)
 * stays the source of truth. The provider output is untrusted JSON and is
 * parsed strictly. Nothing here invents woodworking rules.
 */
import { validateCounter, type CounterParameters } from "./furnitureEngine";
import type { ProposalSource } from "./surveyProposal";

export const COUNTER_CHAT_FORMAT = "rayzen-counter-chat-proposal" as const;
export const COUNTER_CHAT_VERSION = 1 as const;
export const MAX_CHAT_OPERATIONS = 4;
export const MAX_CHAT_TEXT = 1000;
export const COUNTER_FIELDS = ["width", "height", "depth", "thickness"] as const;
export type CounterField = (typeof COUNTER_FIELDS)[number];

export interface SetCounterParameterOperation {
  op: "set-counter-parameter";
  field: CounterField;
  value: number;
  reason: string;
}

export interface CounterChatProposal {
  format: typeof COUNTER_CHAT_FORMAT;
  formatVersion: typeof COUNTER_CHAT_VERSION;
  baseRevisionId: string;
  source: ProposalSource;
  reply: string;
  operations: SetCounterParameterOperation[];
}

export interface CounterChatIssue {
  path: string;
  message: string;
}

export type CounterChatParseResult =
  | { status: "valid"; proposal: CounterChatProposal }
  | { status: "invalid"; issues: CounterChatIssue[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(issues: CounterChatIssue[], path: string, value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.push({ path, message: "Informe um texto não vazio." });
    return "";
  }
  if (value.length > MAX_CHAT_TEXT) {
    issues.push({ path, message: `Use no máximo ${MAX_CHAT_TEXT} caracteres.` });
  }
  return value.trim();
}

/** Strictly parses untrusted provider output. An empty operations list is valid (answer only). */
export function parseCounterChatProposal(raw: unknown): CounterChatParseResult {
  const issues: CounterChatIssue[] = [];
  if (!isRecord(raw)) return { status: "invalid", issues: [{ path: "", message: "A proposta precisa ser um objeto." }] };
  if (raw.format !== COUNTER_CHAT_FORMAT || raw.formatVersion !== COUNTER_CHAT_VERSION) {
    issues.push({ path: "format", message: "Formato de proposta desconhecido." });
  }
  const baseRevisionId = text(issues, "baseRevisionId", raw.baseRevisionId);
  const source = raw.source;
  if (!isRecord(source) || source.kind !== "assistant") {
    issues.push({ path: "source", message: "Identifique o assistente que gerou a proposta." });
  }
  const provider = text(issues, "source.provider", isRecord(source) ? source.provider : undefined);
  const model = text(issues, "source.model", isRecord(source) ? source.model : undefined);
  const reply = text(issues, "reply", raw.reply);

  const operations: SetCounterParameterOperation[] = [];
  if (!Array.isArray(raw.operations)) {
    issues.push({ path: "operations", message: "Informe a lista de operações (pode ser vazia)." });
  } else if (raw.operations.length > MAX_CHAT_OPERATIONS) {
    issues.push({ path: "operations", message: `Uma proposta aceita no máximo ${MAX_CHAT_OPERATIONS} alterações.` });
  } else {
    const seen = new Set<string>();
    for (const [index, item] of raw.operations.entries()) {
      const path = `operations[${index}]`;
      if (!isRecord(item) || item.op !== "set-counter-parameter") {
        issues.push({ path: `${path}.op`, message: "Operação não permitida." });
        continue;
      }
      const field = item.field;
      if (typeof field !== "string" || !(COUNTER_FIELDS as readonly string[]).includes(field)) {
        issues.push({ path: `${path}.field`, message: "Parâmetro desconhecido." });
        continue;
      }
      if (seen.has(field)) issues.push({ path: `${path}.field`, message: "Parâmetro repetido na proposta." });
      seen.add(field);
      const value = item.value;
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        issues.push({ path: `${path}.value`, message: "Informe uma medida em mm maior que zero." });
      }
      operations.push({
        op: "set-counter-parameter",
        field: field as CounterField,
        value: typeof value === "number" ? value : Number.NaN,
        reason: text(issues, `${path}.reason`, item.reason),
      });
    }
  }

  if (issues.length > 0) return { status: "invalid", issues };
  return {
    status: "valid",
    proposal: {
      format: COUNTER_CHAT_FORMAT,
      formatVersion: COUNTER_CHAT_VERSION,
      baseRevisionId,
      source: { kind: "assistant", provider, model },
      reply,
      operations,
    },
  };
}

export type CounterChatDecision = "accept" | "reject";

export type CounterChatApplyResult =
  | { status: "applied"; parameters: CounterParameters; acceptedCount: number }
  | { status: "invalid"; issues: CounterChatIssue[] };

/**
 * Applies the accepted parameter changes as one change and validates the
 * result with the deterministic engine. Any issue leaves the parameters untouched.
 */
export function applyCounterChatProposal(
  parameters: CounterParameters,
  currentRevisionId: string,
  proposal: CounterChatProposal,
  decisions: Record<string, CounterChatDecision>,
): CounterChatApplyResult {
  const issues: CounterChatIssue[] = [];
  if (proposal.baseRevisionId !== currentRevisionId) {
    issues.push({ path: "baseRevisionId", message: "A proposta foi feita para outra revisão." });
  }
  for (const [index, operation] of proposal.operations.entries()) {
    if (decisions[operation.field] === undefined) {
      issues.push({ path: `operations[${index}]`, message: "Aceite ou rejeite cada item antes de aplicar." });
    }
  }
  if (issues.length > 0) return { status: "invalid", issues };

  const accepted = proposal.operations.filter(operation => decisions[operation.field] === "accept");
  if (accepted.length === 0) return { status: "invalid", issues: [{ path: "operations", message: "Nenhum item foi aceito." }] };

  const next: CounterParameters = { ...parameters };
  for (const operation of accepted) next[operation.field] = operation.value;
  const engineIssues = validateCounter(next);
  if (engineIssues.length > 0) {
    return { status: "invalid", issues: engineIssues.map(issue => ({ path: issue.field, message: issue.message })) };
  }
  return { status: "applied", parameters: next, acceptedCount: accepted.length };
}
