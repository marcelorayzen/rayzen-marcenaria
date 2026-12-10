/** Wires the Cloudflare Pages environment into the platform-agnostic handler. */
import type { AssistantRequest } from "../../src/assistantRequest";
import { handleAssistantRequest } from "./assistantHandler";
import { createAnthropicProvider } from "./anthropicProvider";
import { createSupabaseGatewayFactory } from "./supabaseGateway";

export interface AssistantEnv {
  ANTHROPIC_API_KEY?: string;
  ASSISTANT_MODEL?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  AI_MONTHLY_LIMIT_USD?: string;
}

export interface PagesContext {
  request: Request;
  env: AssistantEnv;
}

export async function assistantRoute(context: PagesContext, kind: AssistantRequest["kind"]): Promise<Response> {
  const createGateway = createSupabaseGatewayFactory(context.env);
  if (!createGateway) {
    return new Response(
      JSON.stringify({ status: "error", code: "not-configured", message: "O login não está configurado neste ambiente." }),
      { status: 503, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }
  return handleAssistantRequest(context.request, kind, {
    createGateway,
    provider: createAnthropicProvider(context.env.ANTHROPIC_API_KEY, context.env.ASSISTANT_MODEL || undefined),
    monthlyLimitUsd: Number(context.env.AI_MONTHLY_LIMIT_USD ?? "0"),
  });
}

export function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ status: "error", code: "invalid-request", message: "Use POST." }),
    { status: 405, headers: { "content-type": "application/json; charset=utf-8", allow: "POST" } },
  );
}
