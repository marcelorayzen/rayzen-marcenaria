import { describe, expect, it, vi } from "vitest";
import { photoFromDataUrl, requestChatProposal } from "./assistantClient";
import type { ChatAssistantRequest } from "./assistantRequest";

const body: ChatAssistantRequest = {
  kind: "chat", projectId: "project-1", baseRevisionId: "revision-1", message: "largura 1200",
  parameters: { width: 900, height: 850, depth: 550, thickness: 18 }, history: [],
};

const proposal = {
  format: "rayzen-counter-chat-proposal", formatVersion: 1, baseRevisionId: "revision-1",
  source: { kind: "assistant", provider: "anthropic", model: "fixture-model" },
  reply: "Proponho 1200 mm.",
  operations: [{ op: "set-counter-parameter", field: "width", value: 1200, reason: "Pedido" }],
};

function respond(status: number, payload: unknown) {
  return vi.fn(async (_input: string, _init: RequestInit) => new Response(JSON.stringify(payload), { status }));
}

describe("requestChatProposal", () => {
  it("does not call the server without a session", async () => {
    const fetcher = respond(200, {});
    const result = await requestChatProposal(body, { token: null, fetcher });
    expect(result).toMatchObject({ status: "error", code: "unauthenticated" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends the bearer token and re-validates the proposal", async () => {
    const fetcher = respond(200, { status: "ok", proposal });
    const result = await requestChatProposal(body, { token: "token-1", fetcher });
    expect(result.status).toBe("ok");
    const init = fetcher.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer token-1");
  });

  it("rejects a server answer outside the contract", async () => {
    const fetcher = respond(200, { status: "ok", proposal: { ...proposal, operations: [{ op: "drop" }] } });
    expect(await requestChatProposal(body, { token: "t", fetcher })).toMatchObject({ code: "invalid-output" });
  });

  it("surfaces the server error code and message", async () => {
    const fetcher = respond(429, { status: "error", code: "limit-reached", message: "Limite atingido." });
    expect(await requestChatProposal(body, { token: "t", fetcher })).toEqual({
      status: "error", code: "limit-reached", message: "Limite atingido.",
    });
  });

  it("degrades gracefully on network failure", async () => {
    const fetcher = vi.fn(async () => { throw new TypeError("offline"); });
    expect(await requestChatProposal(body, { token: "t", fetcher })).toMatchObject({ code: "network" });
  });
});

describe("photoFromDataUrl", () => {
  it("splits supported data URLs and refuses others", () => {
    expect(photoFromDataUrl("p-1", "data:image/jpeg;base64,QUJD")).toEqual({ id: "p-1", mediaType: "image/jpeg", base64: "QUJD" });
    expect(photoFromDataUrl("p-1", "data:image/gif;base64,QUJD")).toBeNull();
  });
});
