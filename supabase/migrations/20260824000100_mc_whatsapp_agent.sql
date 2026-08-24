-- Mechanic Connect JA WhatsApp AI Agent — schema
-- All tables prefixed mc_ so they coexist with existing tables in the shared project.
-- Timezone note: everything is stored UTC (timestamptz). Business time is America/Jamaica,
-- UTC-05:00, no DST — convert at the reporting edge, never in storage.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- enums

do $$ begin
  create type mc_lead_type as enum (
    'ROAD_SIDE_LEAD','INSPECTION_LEAD','PARTS_LEAD','SERVICE_LEAD','OHPEL_LEAD',
    'MECHANIC_LEAD','GARAGE_LEAD','APPRENTICESHIP_LEAD','APP_SUPPORT',
    'GENERAL_ENQUIRY','HUMAN_ESCALATION'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type mc_lead_status as enum (
    'New','Qualified','Booking Started','Booking Confirmed','Awaiting Customer',
    'Human Follow-Up Required','Converted','Closed/Lost'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type mc_campaign_tag as enum ('RA','INS','PART','MEC','GAR','APP','OHPEL','EDU');
exception when duplicate_object then null; end $$;

do $$ begin
  create type mc_source as enum (
    'Facebook','Instagram','TikTok','Website','WhatsApp','Google','Referral','Other/Unknown'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type mc_entry_point as enum ('ctwa','organic','link');
exception when duplicate_object then null; end $$;

do $$ begin
  create type mc_owner as enum (
    'AI_AGENT','MC_ADMIN','OHPEL','OHPEL_MGMT','MC_MGMT','PROVIDER','YARDSCALE','APP_TECH'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type mc_direction as enum ('inbound','outbound','echo');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- contacts

create table if not exists mc_contacts (
  id            uuid primary key default gen_random_uuid(),
  wa_id         text not null unique,
  name          text,
  phone         text,
  parish        text,
  first_seen    timestamptz not null default now(),
  last_seen     timestamptz not null default now(),
  opted_out     boolean not null default false,
  opted_out_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- conversations

create table if not exists mc_conversations (
  id                 uuid primary key default gen_random_uuid(),
  contact_id         uuid not null references mc_contacts(id) on delete cascade,
  status             text not null default 'open'
                       check (status in ('open','escalated','human_handling','closed')),
  -- 24h customer service window. Refreshed by every inbound customer message.
  window_expires_at  timestamptz,
  -- 72h free entry-point window opened by a click-to-WhatsApp ad conversation.
  entry_point        mc_entry_point not null default 'organic',
  entry_window_expires_at timestamptz,
  ctwa_clid          text,
  campaign_tag       mc_campaign_tag,
  source             mc_source not null default 'Other/Unknown',
  source_detail      text,
  lead_type          mc_lead_type,
  lead_status        mc_lead_status not null default 'New',
  assigned_owner     mc_owner not null default 'AI_AGENT',
  -- Set when a human takes the thread; the agent stays silent while this is non-null
  -- and within the silence horizon (see conversation.ts / KB §9 re-entry rule).
  escalated_at       timestamptz,
  human_replied_at   timestamptz,
  last_inbound_at    timestamptz,
  last_outbound_at   timestamptz,
  follow_ups_sent    smallint not null default 0,
  closed_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists mc_conversations_contact_idx  on mc_conversations(contact_id);
create index if not exists mc_conversations_open_idx     on mc_conversations(contact_id, status)
  where status <> 'closed';
create index if not exists mc_conversations_followup_idx on mc_conversations(lead_type, lead_status, follow_ups_sent)
  where closed_at is null;

-- ---------------------------------------------------------------- messages

create table if not exists mc_messages (
  id                 uuid primary key default gen_random_uuid(),
  conversation_id    uuid not null references mc_conversations(id) on delete cascade,
  direction          mc_direction not null,
  wa_message_id      text unique,
  msg_type           text,
  body               text,
  media_url          text,
  media_id           text,
  transcript         text,
  transcript_confidence real,
  -- Anthropic usage. cached_tokens = cache_read_input_tokens.
  tokens_in          integer not null default 0,
  tokens_out         integer not null default 0,
  cached_tokens      integer not null default 0,
  cache_write_tokens integer not null default 0,
  -- WhatsApp pricing bucket: 'service' | 'marketing' | 'utility' | 'authentication' | 'free_entry_point' | 'free'
  billable_category  text,
  -- Not optional. The budget conversation with the client depends on it.
  cost_usd           numeric(12,8) not null default 0,
  model              text,
  latency_ms         integer,
  created_at         timestamptz not null default now()
);

create index if not exists mc_messages_conversation_idx on mc_messages(conversation_id, created_at);
create index if not exists mc_messages_created_idx      on mc_messages(created_at);

-- ---------------------------------------------------------------- leads

create table if not exists mc_leads (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references mc_conversations(id) on delete cascade,
  lead_type       mc_lead_type not null,
  fields          jsonb not null default '{}'::jsonb,
  -- 0.0–1.0, fraction of the required capture fields present for this lead type.
  completeness    real not null default 0,
  status          mc_lead_status not null default 'New',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (conversation_id, lead_type)
);

create index if not exists mc_leads_type_idx on mc_leads(lead_type, status);

-- ---------------------------------------------------------------- vehicles

create table if not exists mc_vehicles (
  id         uuid primary key default gen_random_uuid(),
  contact_id uuid not null references mc_contacts(id) on delete cascade,
  year       text,
  make       text,
  model      text,
  reg        text,
  vin        text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mc_vehicles_contact_idx on mc_vehicles(contact_id);

-- ---------------------------------------------------------------- escalations

create table if not exists mc_escalations (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references mc_conversations(id) on delete cascade,
  rule_id         text,
  priority        smallint not null check (priority between 1 and 4),
  owner           mc_owner not null,
  reason          text not null,
  required_action text,
  summary         text,
  -- G5: the customer is told about a handoff ONLY after notified_at is set.
  notified_at     timestamptz,
  notify_error    text,
  acknowledged_at timestamptz,
  -- Set automatically from the Messaging Echo of Admin's own reply (coexistence, §9.3).
  resolved_at     timestamptz,
  resolved_by     text,
  created_at      timestamptz not null default now()
);

create index if not exists mc_escalations_open_idx on mc_escalations(conversation_id, resolved_at);
create index if not exists mc_escalations_p1_idx   on mc_escalations(priority, resolved_at)
  where resolved_at is null;

-- ---------------------------------------------------------------- guardrail events

create table if not exists mc_guardrail_events (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid references mc_conversations(id) on delete set null,
  rule_id         text not null,          -- G1..G6
  matched         text,                   -- the specific fragment that tripped the rule
  blocked_text    text not null,
  action_taken    text not null,          -- 'regenerated' | 'fallback_sent' | 'escalated'
  attempt         smallint not null default 1,
  created_at      timestamptz not null default now()
);

create index if not exists mc_guardrail_rule_idx on mc_guardrail_events(rule_id, created_at);

-- ---------------------------------------------------------------- webhook dedupe

-- Meta retries webhooks. Without this, a retry replays the whole turn.
create table if not exists mc_webhook_events (
  wa_message_id text primary key,
  received_at   timestamptz not null default now()
);

create index if not exists mc_webhook_events_received_idx on mc_webhook_events(received_at);

-- ---------------------------------------------------------------- updated_at

create or replace function mc_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['mc_contacts','mc_conversations','mc_leads','mc_vehicles'] loop
    execute format(
      'drop trigger if exists %I on %I; create trigger %I before update on %I
         for each row execute function mc_touch_updated_at()',
      t || '_touch', t, t || '_touch', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- RLS

-- The Edge Function uses the service-role key and bypasses RLS. Nothing else should read
-- these tables. Deny-by-default so an anon key leak exposes no customer data.
alter table mc_contacts         enable row level security;
alter table mc_conversations    enable row level security;
alter table mc_messages         enable row level security;
alter table mc_leads            enable row level security;
alter table mc_vehicles         enable row level security;
alter table mc_escalations      enable row level security;
alter table mc_guardrail_events enable row level security;
alter table mc_webhook_events   enable row level security;

-- ---------------------------------------------------------------- live config

-- Runtime config, so the client can edit approved facts, the escalation matrix, approved
-- message wording and the knowledge base WITHOUT a redeploy (spec §9.1, §15).
-- The function reads these rows with a short in-memory TTL and falls back to the values
-- bundled at deploy time if a row is missing.
create table if not exists mc_config (
  key        text primary key
               check (key in ('approved_facts','escalation_matrix','approved_messages','pending','knowledge_base')),
  value      jsonb not null,
  version    text,
  updated_at timestamptz not null default now(),
  updated_by text
);

drop trigger if exists mc_config_touch on mc_config;
create trigger mc_config_touch before update on mc_config
  for each row execute function mc_touch_updated_at();

alter table mc_config enable row level security;
