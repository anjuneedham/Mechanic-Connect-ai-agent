-- Voice notes + multi-client scoping.
--
-- Two independent changes, one migration because they touch the same tables:
--
--  1. Voice: audio length, byte size, STT provider and the two new cost lines. Transcription
--     is billed per second of audio and synthesis per character, so neither can be derived
--     from token counts — they need their own columns or the cost report lies.
--
--  2. Multi-client: every row is scoped by client_slug. The same person can be a customer of
--     two clients on one deployment, so mc_contacts.wa_id can no longer be globally unique —
--     it is unique per client. Existing rows are backfilled to 'mechanic-connect', which is
--     correct because that is the only client that has ever run against this database.
--
-- Safe to re-run.

-- ---------------------------------------------------------------- 1. voice columns

alter table mc_messages
  add column if not exists audio_seconds   integer,
  add column if not exists audio_bytes     integer,
  add column if not exists stt_provider    text,
  add column if not exists stt_cost_usd    numeric(12,8) not null default 0,
  add column if not exists tts_characters  integer not null default 0,
  add column if not exists tts_cost_usd    numeric(12,8) not null default 0;

comment on column mc_messages.audio_seconds is
  'Exact length reported by the STT provider. Billing basis for transcription.';
comment on column mc_messages.audio_bytes is
  'Downloaded size. The webhook carries no duration, so the length cap is applied to this.';
comment on column mc_messages.tts_characters is
  'Characters sent to the TTS vendor. Billing basis for synthesis.';
comment on column mc_messages.transcript is
  'Inbound: what the customer said. Outbound voice: what was actually spoken, which differs '
  'from `body` because spoken text is reshaped (no emoji, no links, at most three options).';

-- Voice conversations are the ones worth auditing; this keeps that query cheap.
create index if not exists mc_messages_voice_idx
  on mc_messages (conversation_id, created_at)
  where transcript is not null;

-- ---------------------------------------------------------------- 2. client scoping

alter table mc_contacts
  add column if not exists client_slug text not null default 'mechanic-connect';
alter table mc_conversations
  add column if not exists client_slug text not null default 'mechanic-connect';

-- wa_id was globally unique; it is now unique per client.
alter table mc_contacts drop constraint if exists mc_contacts_wa_id_key;
create unique index if not exists mc_contacts_client_wa_id_key
  on mc_contacts (client_slug, wa_id);

create index if not exists mc_contacts_client_idx      on mc_contacts (client_slug);
create index if not exists mc_conversations_client_idx on mc_conversations (client_slug, status);

-- ---------------------------------------------------------------- 3. mc_config per client

alter table mc_config
  add column if not exists client_slug text not null default 'mechanic-connect';

-- The primary key moves from (key) to (client_slug, key), and 'client' joins the key set so
-- a client's own settings file is editable without a redeploy like everything else.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'mc_config_pkey'
      and (select count(*) from unnest(conkey)) = 1
  ) then
    alter table mc_config drop constraint mc_config_pkey;
    alter table mc_config add primary key (client_slug, key);
  end if;
end $$;

alter table mc_config drop constraint if exists mc_config_key_check;
alter table mc_config add constraint mc_config_key_check check (
  key in ('client','approved_facts','escalation_matrix','approved_messages','pending','knowledge_base')
);

-- ---------------------------------------------------------------- 4. backfill

update mc_contacts      set client_slug = 'mechanic-connect' where client_slug is null;
update mc_conversations set client_slug = 'mechanic-connect' where client_slug is null;
update mc_config        set client_slug = 'mechanic-connect' where client_slug is null;
