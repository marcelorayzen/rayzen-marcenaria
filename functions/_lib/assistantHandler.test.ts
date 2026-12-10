import { describe, expect, it, vi } from "vitest";
import {
  handleAssistantRequest,
  type AssistantDeps,
  type AssistantProvider,
  type ProviderResult,
  type UsageRecord,
  type UserGateway,
} from "./assistantHandler";

const TOKEN = "header.payload-fixture-0123456789.signature";
const usage = { model: "fixture-model", inputTokens: 100, outputTokens: 20, costUsdEstimate: 0.001 };

function gateway(overrides: Partial<UserGateway> = {}) {
  const records: UsageRecord[] = [];
  const value: UserGateway = {
    getUserId: async () => "user-1",
    isInternalUser: async () => true,
    monthTotalUsd: async () => 0,
    recordUsage: async record => { records.push(record); },
    ...overrides,
  };
  return { value, records };
}

function provider(result: ProviderResult): AssistantProvider & { run: ReturnType<typeof vi.fn> } {
  return { providerName: "fixture", model: "fixture-model", run: vi.fn(async () => result) };
}

function deps(g: UserGateway, p: AssistantProvider | null, monthlyLimitUsd = 10): AssistantDeps {
  return { createGateway: () => g, provider: p, monthlyLimitUsd };
}

function chatBody(overrides: Record<string, unknown> = {}) {
  return {
    kind: "chat", projectId: "project-1", baseRevisionId: "revision-1", message: "largura 1200",
    parameters: { width: 900, height: 850, depth: 550, thickness: 18 }, history: [], ...overrides,
  };
}

function surveyBody(overrides: Record<string, unknown> = {}) {
  return {
    kind: "survey", projectId: "project-1", baseRevisionId: "revision-1", note: "",
    photos: [{ id: "photo-1", mediaType: "image/jpeg", base64: "QUJD" }], photoConsentConfirmed: true,
    context: [], ...overrides,
  };
}

function post(body: unknown, token: string | null = TOKEN): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request("https://app.test/api/assistant/chat", { method: "POST", headers, body: JSON.stringify(body) });
}

const chatOutput = {
  reply: "Proponho largura de 1200 mm.",
  operations: [{ op: "set-counter-parameter", field: "width", value: 1200, reason: "Pedido" }],
};

describe("handleAssistantRequest", () => {
  it("returns 401 without a bearer token and never calls the provider", async () => {
    const p = provider({ status: "ok", output: chatOutput, ...usage });
    const response = await handleAssistantRequest(post(chatBody(), null), "chat", deps(gateway().value, p));
    expect(response.status).toBe(401);
    expect(p.run).not.toHaveBeenCalled();
  });

  it("returns 401 when Supabase rejects the session", async () => {
    const g = gateway({ getUserId: async () => null });
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(g.value, provider({ status: "ok", output: chatOutput, ...usage })));
    expect(response.status).toBe(401);
  });

  it("returns 403 for a user without an internal profile", async () => {
    const g = gateway({ isInternalUser: async () => false });
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(g.value, provider({ status: "ok", output: chatOutput, ...usage })));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "forbidden" });
  });

  it("refuses photos without consent before calling the provider", async () => {
    const p = provider({ status: "ok", output: {}, ...usage });
    const response = await handleAssistantRequest(post(surveyBody({ photoConsentConfirmed: false })), "survey", deps(gateway().value, p));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "consent-required" });
    expect(p.run).not.toHaveBeenCalled();
  });

  it("rejects a request sent to the wrong route", async () => {
    const response = await handleAssistantRequest(post(chatBody()), "survey", deps(gateway().value, provider({ status: "ok", output: chatOutput, ...usage })));
    expect(response.status).toBe(400);
  });

  it("returns 503 when the provider is not configured", async () => {
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(gateway().value, null));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "not-configured" });
  });

  it("returns 429 and records a limit event when the monthly limit is reached", async () => {
    const g = gateway({ monthTotalUsd: async () => 10 });
    const p = provider({ status: "ok", output: chatOutput, ...usage });
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(g.value, p, 10));
    expect(response.status).toBe(429);
    expect(p.run).not.toHaveBeenCalled();
    expect(g.records).toMatchObject([{ status: "limit", costUsdEstimate: 0 }]);
  });

  it("treats a missing or zero limit as closed", async () => {
    const p = provider({ status: "ok", output: chatOutput, ...usage });
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(gateway().value, p, 0));
    expect(response.status).toBe(429);
    expect(p.run).not.toHaveBeenCalled();
  });

  it("returns a validated chat proposal and records usage", async () => {
    const g = gateway();
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(g.value, provider({ status: "ok", output: chatOutput, ...usage })));
    expect(response.status).toBe(200);
    const body = await response.json() as { status: string; proposal: Record<string, unknown> };
    expect(body.proposal).toMatchObject({
      format: "rayzen-counter-chat-proposal", baseRevisionId: "revision-1",
      source: { kind: "assistant", provider: "fixture", model: "fixture-model" },
    });
    expect(g.records).toMatchObject([{ status: "ok", kind: "chat", inputTokens: 100, outputTokens: 20 }]);
  });

  it("returns a validated survey proposal stamped with the request revision", async () => {
    const g = gateway();
    const output = {
      operations: [{ op: "add-observation", tempId: "o-1", text: "Tomada no canto", evidenceIds: ["photo-1"] }],
      baseRevisionId: "forged", source: { kind: "assistant", provider: "x", model: "y" },
    };
    const response = await handleAssistantRequest(post(surveyBody()), "survey", deps(g.value, provider({ status: "ok", output, ...usage })));
    expect(response.status).toBe(200);
    const body = await response.json() as { proposal: Record<string, unknown> };
    expect(body.proposal).toMatchObject({ baseRevisionId: "revision-1", source: { provider: "fixture" } });
    expect(g.records).toMatchObject([{ status: "ok", photoCount: 1, photoConsentConfirmed: true }]);
  });

  it("rejects provider output outside the contract and records it", async () => {
    const g = gateway();
    const output = { reply: "ok", operations: [{ op: "delete-everything" }] };
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(g.value, provider({ status: "ok", output, ...usage })));
    expect(response.status).toBe(502);
    expect(g.records).toMatchObject([{ status: "invalid-output" }]);
  });

  it("maps a provider refusal to 422 and records it", async () => {
    const g = gateway();
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(g.value, provider({ status: "refused", ...usage })));
    expect(response.status).toBe(422);
    expect(g.records).toMatchObject([{ status: "refused" }]);
  });

  it("keeps working when the provider is unavailable", async () => {
    const response = await handleAssistantRequest(post(chatBody()), "chat", deps(gateway().value, provider({ status: "unavailable", reason: "error" })));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "provider-unavailable" });
  });
});
