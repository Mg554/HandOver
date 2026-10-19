-- Bedside Handover schema (decision C: critical SBAR fields are NOT NULL columns,
-- structured blocks are JSONB validated on the server).

CREATE TYPE role_t          AS ENUM ('NURSE', 'SUPERVISOR', 'ADMIN');
CREATE TYPE code_status_t   AS ENUM ('FULL_CODE', 'DNR', 'DNI');
CREATE TYPE isolation_t     AS ENUM ('NONE', 'CONTACT', 'DROPLET', 'AIRBORNE');
CREATE TYPE consciousness_t AS ENUM ('ALERT', 'CVPU');
CREATE TYPE shift_t         AS ENUM ('DAY', 'NIGHT');
CREATE TYPE report_status_t AS ENUM ('DRAFT', 'SIGNED_OUT', 'LOCKED');
CREATE TYPE sig_role_t      AS ENUM ('OUT', 'IN');

CREATE TABLE app_user (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  username      text NOT NULL UNIQUE,
  name          text NOT NULL,
  role          role_t NOT NULL DEFAULT 'NURSE',
  password_hash text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  failed_logins integer NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE session (
  id           text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  token_hash   text NOT NULL UNIQUE,
  user_id      text NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX session_user_idx ON session(user_id);

CREATE TABLE patient (
  id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  mrn        text NOT NULL UNIQUE,
  name       text NOT NULL CHECK (length(btrim(name)) > 0),
  age        integer NOT NULL CHECK (age BETWEEN 0 AND 130),
  bed        text NOT NULL CHECK (length(btrim(bed)) > 0),
  ward       text NOT NULL DEFAULT 'ICU',
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX patient_ward_bed_idx ON patient(ward, bed);

CREATE TABLE report (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  patient_id    text NOT NULL REFERENCES patient(id),
  nurse_id      text NOT NULL REFERENCES app_user(id),
  shift         shift_t NOT NULL,
  shift_date    date NOT NULL,
  status        report_status_t NOT NULL DEFAULT 'DRAFT',
  version       integer NOT NULL DEFAULT 1,

  -- S: critical fields, never NULL, never blank
  diagnosis     text NOT NULL CHECK (length(btrim(diagnosis)) > 0),
  stay_day      integer NOT NULL CHECK (stay_day BETWEEN 0 AND 1000),
  code_status   code_status_t NOT NULL,
  isolation     isolation_t NOT NULL DEFAULT 'NONE',
  allergy       text NOT NULL CHECK (length(btrim(allergy)) > 0), -- 'NONE' or allergen + reaction
  fall_risk     boolean NOT NULL DEFAULT false,
  pressure_risk boolean NOT NULL DEFAULT false,

  -- B
  history       text NOT NULL DEFAULT '',
  meds          jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(meds) = 'array'),
  lines         jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(lines) = 'array'),

  -- A: vitals are critical
  hr            integer NOT NULL CHECK (hr BETWEEN 0 AND 300),
  sbp           integer NOT NULL CHECK (sbp BETWEEN 0 AND 350),
  rr            integer NOT NULL CHECK (rr BETWEEN 0 AND 100),
  spo2          integer NOT NULL CHECK (spo2 BETWEEN 0 AND 100),
  temp          numeric(4,1) NOT NULL CHECK (temp BETWEEN 25 AND 45),
  consciousness consciousness_t NOT NULL DEFAULT 'ALERT',
  on_oxygen     boolean NOT NULL DEFAULT false,
  vitals_at     timestamptz NOT NULL,
  assessment    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(assessment) = 'object'),
  labs          text NOT NULL DEFAULT '',

  -- R
  tasks         text NOT NULL CHECK (length(btrim(tasks)) > 0),
  call_params   text NOT NULL CHECK (length(btrim(call_params)) > 0),
  rec_flags     jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rec_flags) = 'object'),
  note          text NOT NULL DEFAULT '',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (patient_id, shift_date, shift)
);
CREATE INDEX report_nurse_date_idx ON report(nurse_id, shift_date);

CREATE TABLE signature (
  id           text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  report_id    text NOT NULL REFERENCES report(id),
  role         sig_role_t NOT NULL,
  user_id      text NOT NULL REFERENCES app_user(id),
  signed_at    timestamptz NOT NULL DEFAULT now(),
  content_hash text NOT NULL,
  UNIQUE (report_id, role)
);

CREATE TABLE addendum (
  id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  report_id  text NOT NULL REFERENCES report(id),
  user_id    text NOT NULL REFERENCES app_user(id),
  text       text NOT NULL CHECK (length(btrim(text)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addendum_report_idx ON addendum(report_id);

CREATE TABLE audit_event (
  id        bigserial PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  user_id   text,
  action    text NOT NULL,
  entity    text NOT NULL,
  entity_id text,
  detail    jsonb NOT NULL DEFAULT '{}'::jsonb,
  prev_hash text NOT NULL,
  hash      text NOT NULL UNIQUE
);
CREATE INDEX audit_entity_idx ON audit_event(entity, entity_id);
