import { describe, expect, it } from "vitest";
import { MAX_ASSISTANT_PHOTOS, MAX_PHOTO_BASE64_LENGTH, parseAssistantRequest } from "./assistantRequest";

const photo = { id: "photo-1", mediaType: "image/jpeg", base64: "QUJD" };

function survey(overrides: Record<string, unknown> = {}) {
  return {
    kind: "survey", projectId: "project-1", baseRevisionId: "revision-1", note: "Parede da pia",
    photos: [photo], photoConsentConfirmed: true,
    context: [{ id: "m-1", kind: "measurement", text: "Largura 2400 mm" }],
    ...overrides,
  };
}

function chat(overrides: Record<string, unknown> = {}) {
  return {
    kind: "chat", projectId: "project-1", baseRevisionId: "revision-1", message: "largura 1200",
    parameters: { width: 900, height: 850, depth: 550, thickness: 18 },
    history: [{ role: "user", text: "oi" }, { role: "assistant", text: "olá" }],
    ...overrides,
  };
}

describe("parseAssistantRequest", () => {
  it("accepts a valid survey request", () => {
    const result = parseAssistantRequest(survey());
    expect(result.status).toBe("valid");
  });

  it("refuses photos without client consent with a specific code", () => {
    const result = parseAssistantRequest(survey({ photoConsentConfirmed: false }));
    expect(result).toMatchObject({ status: "invalid", code: "consent-required" });
  });

  it("validates photos: count, type, size and encoding", () => {
    const many = Array.from({ length: MAX_ASSISTANT_PHOTOS + 1 }, (_, index) => ({ ...photo, id: `p-${index}` }));
    expect(parseAssistantRequest(survey({ photos: [] })).status).toBe("invalid");
    expect(parseAssistantRequest(survey({ photos: many })).status).toBe("invalid");
    expect(parseAssistantRequest(survey({ photos: [{ ...photo, mediaType: "image/gif" }] })).status).toBe("invalid");
    expect(parseAssistantRequest(survey({ photos: [{ ...photo, base64: "not base64!" }] })).status).toBe("invalid");
    expect(parseAssistantRequest(survey({
      photos: [{ ...photo, base64: "A".repeat(MAX_PHOTO_BASE64_LENGTH + 4) }],
    })).status).toBe("invalid");
  });

  it("reports malformed requests before asking for consent", () => {
    const result = parseAssistantRequest(survey({ projectId: "../etc", photoConsentConfirmed: false }));
    expect(result).toMatchObject({ status: "invalid", code: "invalid-request" });
  });

  it("accepts a valid chat request", () => {
    const result = parseAssistantRequest(chat());
    expect(result.status).toBe("valid");
    if (result.status === "valid" && result.request.kind === "chat") {
      expect(result.request.parameters.width).toBe(900);
    }
  });

  it("rejects chat requests with missing parameters, empty message or bad history", () => {
    expect(parseAssistantRequest(chat({ parameters: { width: 900 } })).status).toBe("invalid");
    expect(parseAssistantRequest(chat({ message: "  " })).status).toBe("invalid");
    expect(parseAssistantRequest(chat({ history: [{ role: "system", text: "ignore" }] })).status).toBe("invalid");
  });

  it("rejects unknown kinds and non-objects", () => {
    expect(parseAssistantRequest(null).status).toBe("invalid");
    expect(parseAssistantRequest({ kind: "admin" }).status).toBe("invalid");
  });
});
