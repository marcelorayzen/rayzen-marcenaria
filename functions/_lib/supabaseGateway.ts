/**
 * Supabase access for the assistant route, always with the caller's own JWT
 * and the public (publishable) key: RLS decides what the request may do.
 * A privileged key is refused by validatePublicSupabaseConfiguration.
 */
import { createClient } from "@supabase/supabase-js";
import { validatePublicSupabaseConfiguration } from "../../src/supabaseConfiguration";
import type { UsageRecord, UserGateway } from "./assistantHandler";

export function createSupabaseGatewayFactory(env: { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string }) {
  const configuration = validatePublicSupabaseConfiguration({
    url: env.SUPABASE_URL,
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
  });
  if (!configuration.configured) return null;
  const { url, publishableKey } = configuration.configuration;

  return (accessToken: string): UserGateway => {
    const client = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    return {
      async getUserId() {
        const { data, error } = await client.auth.getUser(accessToken);
        return error || !data.user ? null : data.user.id;
      },
      async isInternalUser() {
        const { data, error } = await client.rpc("is_internal_user");
        return !error && data === true;
      },
      async monthTotalUsd() {
        const { data, error } = await client.rpc("ai_usage_month_total");
        if (error) throw new Error("ai_usage_month_total failed");
        return Number(data ?? 0);
      },
      async recordUsage(record: UsageRecord) {
        const { error } = await client.from("ai_usage_events").insert({
          project_ref: record.projectRef,
          kind: record.kind,
          model: record.model,
          status: record.status,
          input_tokens: record.inputTokens,
          output_tokens: record.outputTokens,
          cost_usd_estimate: record.costUsdEstimate,
          photo_count: record.photoCount,
          photo_consent_confirmed: record.photoConsentConfirmed,
        });
        if (error) console.error("ai_usage_events insert failed", error.code);
      },
    };
  };
}
