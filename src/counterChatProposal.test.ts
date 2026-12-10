import { describe, expect, it } from "vitest";
import {
  applyCounterChatProposal,
  MAX_CHAT_OPERATIONS,
  parseCounterChatProposal,
  type CounterChatProposal,
} from "./counterChatProposal";
import type { CounterParameters } from "./furnitureEngine";

/** Illustrative values only — not workshop data. */
const parameters: CounterParameters = { width: 900, height: 850, depth: 550, thickness: 18 };

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: "rayzen-counter-chat-proposal",
    formatVersion: 1,
    baseRevisionId: "revision-1",
    source: { kind: "assistant", provider: "fixture-provider", model: "fixture-model" },
    reply: "Proponho aumentar a largura.",
    operations: [{ op: "set-counter-parameter", field: "width", value: 1200, reason: "Pedido na conversa" }],
    ...overrides,
  };
}

function valid(overrides: Record<string, unknown> = {}): CounterChatProposal {
  const result = parseCounterChatProposal(raw(overrides));
  if (result.status !== "valid") throw new Error(JSON.stringify(result.issues));
  return result.proposal;
}

describe("parseCounterChatProposal", () => {
  it("accepts a well-formed proposal", () => {
    const proposal = valid();
    expect(proposal.operations).toHaveLength(1);
    expect(proposal.source.kind).toBe("assistant");
  });

  it("accepts an answer without operations", () => {
    expect(valid({ operations: [] }).operations).toEqual([]);
  });

  it("rejects non-objects and unknown formats", () => {
    expect(parseCounterChatProposal("x").status).toBe("invalid");
    expect(parseCounterChatProposal(raw({ format: "other" })).status).toBe("invalid");
  });

  it("rejects operations outside the allow-list", () => {
    const result = parseCounterChatProposal(raw({ operations: [{ op: "delete-project" }] }));
    expect(result.status).toBe("invalid");
  });

  it("rejects unknown fields, repeated fields and non-positive values", () => {
    expect(parseCounterChatProposal(raw({
      operations: [{ op: "set-counter-parameter", field: "price", value: 1, reason: "x" }],
    })).status).toBe("invalid");
    expect(parseCounterChatProposal(raw({
      operations: [
        { op: "set-counter-parameter", field: "width", value: 1000, reason: "a" },
        { op: "set-counter-parameter", field: "width", value: 1100, reason: "b" },
      ],
    })).status).toBe("invalid");
    expect(parseCounterChatProposal(raw({
      operations: [{ op: "set-counter-parameter", field: "width", value: -5, reason: "x" }],
    })).status).toBe("invalid");
  });

  it("limits the number of operations and the reply length", () => {
    const many = Array.from({ length: MAX_CHAT_OPERATIONS + 1 }, () => ({
      op: "set-counter-parameter", field: "width", value: 1000, reason: "x",
    }));
    expect(parseCounterChatProposal(raw({ operations: many })).status).toBe("invalid");
    expect(parseCounterChatProposal(raw({ reply: "a".repeat(1001) })).status).toBe("invalid");
  });
});

describe("applyCounterChatProposal", () => {
  it("applies only accepted changes", () => {
    const proposal = valid({
      operations: [
        { op: "set-counter-parameter", field: "width", value: 1200, reason: "a" },
        { op: "set-counter-parameter", field: "depth", value: 600, reason: "b" },
      ],
    });
    const result = applyCounterChatProposal(parameters, "revision-1", proposal, { width: "accept", depth: "reject" });
    expect(result).toEqual({ status: "applied", parameters: { ...parameters, width: 1200 }, acceptedCount: 1 });
  });

  it("requires a decision for every item and at least one acceptance", () => {
    const proposal = valid();
    expect(applyCounterChatProposal(parameters, "revision-1", proposal, {}).status).toBe("invalid");
    expect(applyCounterChatProposal(parameters, "revision-1", proposal, { width: "reject" }).status).toBe("invalid");
  });

  it("refuses a proposal made for another revision", () => {
    const result = applyCounterChatProposal(parameters, "revision-2", valid(), { width: "accept" });
    expect(result.status).toBe("invalid");
  });

  it("keeps the deterministic engine as the final check", () => {
    const proposal = valid({ operations: [{ op: "set-counter-parameter", field: "width", value: 30, reason: "x" }] });
    const result = applyCounterChatProposal(parameters, "revision-1", proposal, { width: "accept" });
    expect(result.status).toBe("invalid");
    if (result.status === "invalid") expect(result.issues[0].path).toBe("width");
  });
});
