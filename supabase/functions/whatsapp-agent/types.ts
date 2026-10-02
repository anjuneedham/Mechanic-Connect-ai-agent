// Shared types. Exact strings mirror the KB and the migration enums — do not drift.

export type LeadType =
  | "ROAD_SIDE_LEAD"
  | "INSPECTION_LEAD"
  | "PARTS_LEAD"
  | "SERVICE_LEAD"
  | "OHPEL_LEAD"
  | "MECHANIC_LEAD"
  | "GARAGE_LEAD"
  | "APPRENTICESHIP_LEAD"
  | "APP_SUPPORT"
  | "GENERAL_ENQUIRY"
  | "HUMAN_ESCALATION";

export type LeadStatus =
  | "New"
  | "Qualified"
  | "Booking Started"
  | "Booking Confirmed"
  | "Awaiting Customer"
  | "Human Follow-Up Required"
  | "Converted"
  | "Closed/Lost";

export type CampaignTag = "RA" | "INS" | "PART" | "MEC" | "GAR" | "APP" | "OHPEL" | "EDU";

export type Source =
  | "Facebook"
  | "Instagram"
  | "TikTok"
  | "Website"
  | "WhatsApp"
  | "Google"
  | "Referral"
  | "Other/Unknown";

export type EntryPoint = "ctwa" | "organic" | "link";

export type Owner =
  | "AI_AGENT"
  | "MC_ADMIN"
  | "OHPEL"
  | "OHPEL_MGMT"
  | "MC_MGMT"
  | "PROVIDER"
  | "YARDSCALE"
  | "APP_TECH";

export type Priority = 1 | 2 | 3 | 4;

export type RoadsideCategory =
  | "Battery/Starting"
  | "Tyre"
  | "Mechanical"
  | "Fuel"
  | "Recovery/Towing"
  | "Unknown";

export interface Contact {
  id: string;
  /** Multi-tenant: the same person may be a customer of two clients. */
  client_slug: string;
  wa_id: string;
  name: string | null;
  phone: string | null;
  parish: string | null;
  opted_out: boolean;
}

export interface Conversation {
  id: string;
  client_slug: string;
  contact_id: string;
  status: "open" | "escalated" | "human_handling" | "closed";
  window_expires_at: string | null;
  entry_point: EntryPoint;
  entry_window_expires_at: string | null;
  ctwa_clid: string | null;
  campaign_tag: CampaignTag | null;
  source: Source;
  source_detail: string | null;
  lead_type: LeadType | null;
  lead_status: LeadStatus;
  assigned_owner: Owner;
  escalated_at: string | null;
  human_replied_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  follow_ups_sent: number;
  closed_at: string | null;
}

export interface ApprovedFacts {
  prices: Record<string, number>;
  services_ohpel: string[];
  inspection_points: string[];
  contact: { whatsapp: string | null; website: string | null };
  hours: string | null;
  location: string | null;
  roadside_coverage: string | null;
  roadside_pricing: string | null;
  delivery_areas: string | null;
  delivery_charges: string | null;
  payment_methods: string | null;
  app_links: { customer: string | null; garage: string | null };
  [k: string]: unknown;
}

export interface EscalationRule {
  id: string;
  situation: string;
  lead_types: string[];
  priority: Priority;
  owner: Owner;
  required_action: string;
}

export interface EscalationMatrix {
  defaults: { owner: Owner; priority: Priority; notify: string };
  notification_policy: Record<string, unknown>;
  priorities: Record<string, { label: string; scope: string }>;
  rules: EscalationRule[];
  [k: string]: unknown;
}

export interface ApprovedMessages {
  [k: string]: { approved?: boolean; text?: string | null; [x: string]: unknown } | unknown;
}

/** A normalised inbound WhatsApp message, whatever type it arrived as. */
export interface InboundMessage {
  waMessageId: string;
  waId: string;
  profileName: string | null;
  type: string;
  text: string | null;
  mediaId: string | null;
  mimeType: string | null;
  location: { latitude: number; longitude: number; name?: string; address?: string } | null;
  referral: {
    source_type?: string;
    source_id?: string;
    source_url?: string;
    headline?: string;
    ctwa_clid?: string;
  } | null;
  timestamp: number;
  /** Coexistence: an outbound message the Admin sent from the Business App. */
  isEcho: boolean;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

// ---------------------------------------------------------------- per-client config

/**
 * One client's settings (config/clients/<slug>/client.json). Secrets are never in here —
 * they come from env, optionally suffixed per client. See .env.example.
 */
export interface ClientConfig {
  slug: string;
  name: string;
  service_business?: string | null;
  timezone?: string;
  utc_offset_minutes?: number;
  whatsapp?: {
    phone_number_id?: string | null;
    display_number?: string | null;
    published_contact?: string | null;
  };
  /** KB §14 destinations. `email` is interface-only in v1 — nothing sends it. */
  handoff?: {
    whatsapp?: string | null;
    email?: string | null;
  };
  /** Local 24h [open, close] per day; null means closed. Absent/empty means UNKNOWN. */
  business_hours?: Partial<
    Record<"sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat", [string, string] | null>
  >;
  promo?: {
    /** Inclusive ISO date. Past it, guardrail G1 stops allowing the promotional figure. */
    inspection_promo_end_date?: string | null;
  };
  voice?: {
    /** Outbound TTS. Off by default, per client, knowingly. */
    reply_with_voice?: boolean;
    voice_id?: string | null;
    model_id?: string;
    output_format?: string;
    max_reply_chars?: number;
    max_spoken_options?: number;
  };
  stt?: {
    language?: string;
    /** Biases Whisper toward Jamaican English, Patois and local place names. */
    prompt_hint?: string;
  };
  [k: string]: unknown;
}
