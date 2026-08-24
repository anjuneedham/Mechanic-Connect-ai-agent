#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read
/**
 * backfill.ts — recompute derived columns over existing rows.
 *
 * Needed whenever the derivation rules change: a new campaign tag, a corrected source map, a
 * changed completeness definition. It never invents data — it only re-derives from what is
 * already stored, and it will not touch a lead_status a human set.
 *
 *   deno task backfill -- --what completeness
 *   deno task backfill -- --what campaign-tags --dry
 */
import { Db, eq } from "../supabase/functions/whatsapp-agent/db.ts";
import { tagFromRef } from "../supabase/functions/whatsapp-agent/classify.ts";
import type { LeadType } from "../supabase/functions/whatsapp-agent/types.ts";

const arg = (n: string) => {
  const i = Deno.args.indexOf(`--${n}`);
  return i >= 0 ? Deno.args[i + 1] ?? null : null;
};
const dry = Deno.args.includes("--dry");
const what = arg("what") ?? "all";
const db = new Db();

const CORE: Partial<Record<LeadType, string[]>> = {
  ROAD_SIDE_LEAD: ["name", "contact", "location", "problem", "is_safe"],
  INSPECTION_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "preferred_date"],
  PARTS_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "part"],
  SERVICE_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "problem"],
  OHPEL_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "problem"],
  MECHANIC_LEAD: ["name", "contact", "parish", "experience_years", "expertise"],
  GARAGE_LEAD: ["garage_name", "contact_person", "contact", "location", "services"],
  APPRENTICESHIP_LEAD: ["name", "contact", "parish", "area_of_interest"],
  APP_SUPPORT: ["name", "contact", "app_used", "action_attempted"],
};

if (what === "completeness" || what === "all") {
  const leads = await db.select<{
    id: string;
    lead_type: LeadType;
    fields: Record<string, unknown>;
    completeness: number;
  }>("mc_leads", "select=id,lead_type,fields,completeness");

  let changed = 0;
  for (const l of leads) {
    const required = CORE[l.lead_type] ?? ["name", "contact"];
    const have = required.filter((f) => {
      const v = l.fields?.[f];
      return v !== undefined && v !== null && String(v).trim() !== "";
    }).length;
    const score = Math.round((have / required.length) * 100) / 100;
    if (Math.abs(score - (l.completeness ?? 0)) < 0.005) continue;
    changed++;
    if (!dry) await db.update("mc_leads", eq("id", l.id), { completeness: score });
  }
  console.log(
    `completeness: ${changed} of ${leads.length} row(s) ${dry ? "would change" : "updated"}`,
  );
}

if (what === "campaign-tags" || what === "all") {
  const convs = await db.select<
    { id: string; source_detail: string | null; campaign_tag: string | null }
  >(
    "mc_conversations",
    "select=id,source_detail,campaign_tag&campaign_tag=is.null&source_detail=not.is.null",
  );
  let changed = 0;
  for (const c of convs) {
    const tag = tagFromRef(c.source_detail);
    if (!tag) continue;
    changed++;
    if (!dry) await db.update("mc_conversations", eq("id", c.id), { campaign_tag: tag });
  }
  console.log(
    `campaign-tags: ${changed} of ${convs.length} row(s) ${dry ? "would change" : "updated"}`,
  );
}

if (what === "costs" || what === "all") {
  // Flags any outbound message logged without a cost. Never fabricates one — it reports, so
  // a gap in the budget record is visible rather than silently zeroed.
  const rows = await db.select<{ id: string; created_at: string }>(
    "mc_messages",
    "select=id,created_at&direction=eq.outbound&cost_usd=eq.0&tokens_out=gt.0&limit=500",
  );
  console.log(
    `costs: ${rows.length} outbound message(s) have tokens but zero cost — check the rate env vars`,
  );
}
