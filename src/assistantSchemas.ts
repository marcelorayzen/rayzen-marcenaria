/**
 * JSON Schemas sent to the provider as structured-output formats.
 *
 * They only use the subset providers accept (anyOf, const, enum,
 * additionalProperties:false; no numeric or length limits). The limits are
 * still enforced: every response is re-parsed by parseSurveyProposal /
 * parseCounterChatProposal before anything reaches the UI.
 */
import { COUNTER_FIELDS } from "./counterChatProposal";

const stringArray = { type: "array", items: { type: "string" } } as const;

export const SURVEY_PROVIDER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["operations"],
  properties: {
    operations: {
      type: "array",
      items: {
        anyOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["op", "tempId", "label", "value", "unit", "context", "evidenceIds"],
            properties: {
              op: { type: "string", const: "add-measurement" },
              tempId: { type: "string" },
              label: { type: "string" },
              value: { type: "number" },
              unit: { type: "string", const: "mm" },
              context: { type: "string" },
              evidenceIds: stringArray,
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["op", "tempId", "text", "evidenceIds"],
            properties: {
              op: { type: "string", const: "add-observation" },
              tempId: { type: "string" },
              text: { type: "string" },
              evidenceIds: stringArray,
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["op", "tempId", "description", "sourceRecordIds"],
            properties: {
              op: { type: "string", const: "add-pending-item" },
              tempId: { type: "string" },
              description: { type: "string" },
              sourceRecordIds: stringArray,
            },
          },
        ],
      },
    },
  },
} as const;

export const COUNTER_CHAT_PROVIDER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "operations"],
  properties: {
    reply: { type: "string" },
    operations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["op", "field", "value", "reason"],
        properties: {
          op: { type: "string", const: "set-counter-parameter" },
          field: { type: "string", enum: [...COUNTER_FIELDS] },
          value: { type: "number" },
          reason: { type: "string" },
        },
      },
    },
  },
} as const;
