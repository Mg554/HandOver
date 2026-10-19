-- 003_client_shapes.sql
-- Align the server to the bedside client (src/core.js) exactly.
--   * report columns are renamed to the client field names (dx, bp, call, ...)
--   * meds / lines / assess / reco are JSONB in the client's literal shapes
--   * consciousness / on_oxygen are dropped (the client does not capture them)
--   * signature may be voided once (return-for-correction keeps history)
--   * DRAFT -> SIGNED_OUT -> LOCKED, plus SIGNED_OUT -> DRAFT (return-for-correction)
-- Critical SBAR fields remain NOT NULL columns. 001 and 002 are already applied
-- elsewhere and must never be edited; this file transforms them forward.

-- ============================================================== S (critical)
ALTER TABLE report RENAME COLUMN diagnosis TO dx;
ALTER TABLE report RENAME COLUMN stay_day  TO day;
ALTER TABLE report ALTER COLUMN day DROP NOT NULL;               -- client "day" is optional

ALTER TABLE report RENAME COLUMN code_status TO code;
ALTER TABLE report ALTER COLUMN code TYPE text
  USING (CASE code::text WHEN 'FULL_CODE' THEN 'Full Code' WHEN 'DNR' THEN 'DNR' ELSE 'DNI' END);
ALTER TABLE report ADD CONSTRAINT report_code_values_check CHECK (code IN ('Full Code', 'DNR', 'DNI'));

ALTER TABLE report RENAME COLUMN isolation TO iso;
ALTER TABLE report ALTER COLUMN iso DROP DEFAULT;
ALTER TABLE report ALTER COLUMN iso TYPE text
  USING (CASE iso::text
           WHEN 'CONTACT'  THEN 'عزل تماسي'
           WHEN 'DROPLET'  THEN 'عزل رذاذي'
           WHEN 'AIRBORNE' THEN 'عزل هوائي'
           ELSE 'لا يوجد' END);
ALTER TABLE report ALTER COLUMN iso SET DEFAULT 'لا يوجد';
ALTER TABLE report ADD CONSTRAINT report_iso_values_check
  CHECK (iso IN ('لا يوجد', 'عزل تماسي', 'عزل رذاذي', 'عزل هوائي'));

ALTER TABLE report RENAME COLUMN fall_risk     TO falls;
ALTER TABLE report RENAME COLUMN pressure_risk TO press;

DROP TYPE code_status_t;
DROP TYPE isolation_t;

-- ============================================================== B
ALTER TABLE report RENAME COLUMN history TO hist;

-- meds: legacy [{ category, name, dose }] -> client [{ cat, label, items: [name, ...] }]
UPDATE report SET meds = COALESCE((
  SELECT jsonb_agg(jsonb_build_object('cat', g.cat, 'label', '', 'items', g.items) ORDER BY g.ord)
  FROM (
    SELECT
      CASE e->>'category'
        WHEN 'VASOPRESSOR' THEN 'vaso'
        WHEN 'SEDATIVE'    THEN 'sedation'
        WHEN 'ALERT_RX'    THEN 'alert'
        ELSE 'other' END AS cat,
      jsonb_agg(COALESCE(e->>'name', '') ORDER BY t.ord) AS items,
      min(t.ord) AS ord
    FROM jsonb_array_elements(meds) WITH ORDINALITY AS t(e, ord)
    GROUP BY 1
  ) g
), '[]'::jsonb)
WHERE jsonb_typeof(meds) = 'array' AND jsonb_array_length(meds) > 0;

-- lines: legacy array of {type,site,side,insertedOn,size} -> client structured object
DO $$
DECLARE cname text;
BEGIN
  SELECT conname INTO cname FROM pg_constraint
   WHERE conrelid = 'report'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%jsonb_typeof(lines)%';
  IF cname IS NOT NULL THEN EXECUTE format('ALTER TABLE report DROP CONSTRAINT %I', cname); END IF;
END $$;

UPDATE report SET lines = jsonb_build_object(
  'cvc', COALESCE((SELECT jsonb_build_object(
            'type', CASE e->>'type' WHEN 'CVC' THEN 'cvc' WHEN 'TEMP_CATH' THEN 'temp' WHEN 'MIDLINE' THEN 'midline' ELSE 'none' END,
            'vein', CASE lower(COALESCE(e->>'site', 'none'))
                      WHEN 'jugular' THEN 'jugular' WHEN 'subclavian' THEN 'subclavian'
                      WHEN 'femoral' THEN 'femoral' WHEN 'picc' THEN 'picc'
                      WHEN 'other' THEN 'other' ELSE 'none' END,
            'veinOther', '', 'side', CASE e->>'side' WHEN 'LEFT' THEN 'lt' ELSE 'rt' END)
          FROM jsonb_array_elements(lines) e
          WHERE e->>'type' IN ('CVC', 'TEMP_CATH', 'MIDLINE') LIMIT 1),
        '{"type":"none","vein":"none","veinOther":"","side":"rt"}'::jsonb),
  'piv', COALESCE((SELECT jsonb_build_object(
            'vein', CASE lower(COALESCE(e->>'site', 'none'))
                      WHEN 'antecubital' THEN 'antecubital' WHEN 'basilic' THEN 'basilic'
                      WHEN 'cephalic' THEN 'cephalic' WHEN 'forearm' THEN 'forearm'
                      WHEN 'hand_dorsum' THEN 'hand' WHEN 'hand' THEN 'hand'
                      WHEN 'other' THEN 'other' ELSE 'none' END,
            'veinOther', '', 'side', CASE e->>'side' WHEN 'LEFT' THEN 'lt' ELSE 'rt' END, 'note', '')
          FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'PIV' LIMIT 1),
        '{"vein":"none","veinOther":"","side":"rt","note":""}'::jsonb),
  'art', COALESCE((SELECT jsonb_build_object(
            'site', CASE lower(COALESCE(e->>'site', 'none'))
                      WHEN 'radial' THEN 'radial' WHEN 'femoral' THEN 'femoral'
                      WHEN 'dp' THEN 'dp' ELSE 'none' END,
            'side', CASE e->>'side' WHEN 'LEFT' THEN 'lt' ELSE 'rt' END)
          FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'ARTERIAL' LIMIT 1),
        '{"site":"none","side":"rt"}'::jsonb),
  'drain', COALESCE((SELECT jsonb_build_object(
            'site', CASE lower(COALESCE(e->>'site', 'other'))
                      WHEN 'abd' THEN 'abd' WHEN 'head' THEN 'head' ELSE 'other' END, 'note', '')
          FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'DRAIN' LIMIT 1),
        '{"site":"none","note":""}'::jsonb),
  'tubes', jsonb_build_object(
    'ett',   COALESCE((SELECT jsonb_build_object('on', 1, 'size', COALESCE(e->>'size', ''), 'date', COALESCE(e->>'insertedOn', '')) FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'ETT'   LIMIT 1), '{"on":0,"size":"","date":""}'::jsonb),
    'trach', COALESCE((SELECT jsonb_build_object('on', 1, 'size', COALESCE(e->>'size', ''), 'date', COALESCE(e->>'insertedOn', '')) FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'TRACH' LIMIT 1), '{"on":0,"size":"","date":""}'::jsonb),
    'peg',   COALESCE((SELECT jsonb_build_object('on', 1, 'size', COALESCE(e->>'size', ''), 'date', COALESCE(e->>'insertedOn', '')) FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'PEG'   LIMIT 1), '{"on":0,"size":"","date":""}'::jsonb),
    'ngt',   COALESCE((SELECT jsonb_build_object('on', 1, 'size', COALESCE(e->>'size', ''), 'date', COALESCE(e->>'insertedOn', '')) FROM jsonb_array_elements(lines) e WHERE e->>'type' = 'NGT'   LIMIT 1), '{"on":0,"size":"","date":""}'::jsonb)
  ),
  'note', ''
)
WHERE jsonb_typeof(lines) = 'array';

-- the old check only allows arrays; swap it for the client object shape
DO $$
DECLARE cname text;
BEGIN
  SELECT conname INTO cname FROM pg_constraint
   WHERE conrelid = 'report'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%jsonb_typeof(lines)%';
  IF cname IS NOT NULL THEN EXECUTE format('ALTER TABLE report DROP CONSTRAINT %I', cname); END IF;
END $$;
ALTER TABLE report ALTER COLUMN lines SET DEFAULT
  '{"cvc":{"type":"none","vein":"none","veinOther":"","side":"rt"},"piv":{"vein":"none","veinOther":"","side":"rt","note":""},"art":{"site":"none","side":"rt"},"drain":{"site":"none","note":""},"tubes":{"ett":{"on":0,"size":"","date":""},"trach":{"on":0,"size":"","date":""},"peg":{"on":0,"size":"","date":""},"ngt":{"on":0,"size":"","date":""}},"note":""}'::jsonb;
ALTER TABLE report ADD CONSTRAINT report_lines_object_check CHECK (jsonb_typeof(lines) = 'object');

-- ============================================================== A
ALTER TABLE report RENAME COLUMN sbp       TO bp;
ALTER TABLE report RENAME COLUMN vitals_at TO vts;
ALTER TABLE report ALTER COLUMN vts DROP NOT NULL;               -- client "vts" is optional (0 = none)
ALTER TABLE report RENAME COLUMN assessment TO assess;
ALTER TABLE report DROP COLUMN consciousness;
ALTER TABLE report DROP COLUMN on_oxygen;

-- assess: legacy { flags: {...}, notes: {...} } -> client { key: { on, note } }
UPDATE report SET assess = jsonb_build_object(
  'pain',  jsonb_build_object('on', CASE WHEN (assess->'flags'->>'pain')::boolean  THEN 1 ELSE 0 END, 'note', COALESCE(assess->'notes'->>'pain',  '')),
  'resp',  jsonb_build_object('on', CASE WHEN (assess->'flags'->>'resp')::boolean  THEN 1 ELSE 0 END, 'note', COALESCE(assess->'notes'->>'resp', '')),
  'fluid', jsonb_build_object('on', CASE WHEN (assess->'flags'->>'fluid')::boolean THEN 1 ELSE 0 END, 'note', COALESCE(assess->'notes'->>'fluid', '')),
  'wound', jsonb_build_object('on', CASE WHEN (assess->'flags'->>'wound')::boolean THEN 1 ELSE 0 END, 'note', COALESCE(assess->'notes'->>'wound', '')),
  'neuro', jsonb_build_object('on', CASE WHEN (assess->'flags'->>'neuro')::boolean THEN 1 ELSE 0 END, 'note', COALESCE(assess->'notes'->>'neuro', '')),
  'nutr',  jsonb_build_object('on', CASE WHEN ((assess->'flags'->>'nutr') IS NOT NULL AND (assess->'flags'->>'nutr')::boolean) OR ((assess->'flags'->>'nutrition') IS NOT NULL AND (assess->'flags'->>'nutrition')::boolean) THEN 1 ELSE 0 END,
                                'note', COALESCE(assess->'notes'->>'nutr', assess->'notes'->>'nutrition', ''))
);
ALTER TABLE report ALTER COLUMN assess SET DEFAULT
  '{"pain":{"on":0,"note":""},"resp":{"on":0,"note":""},"fluid":{"on":0,"note":""},"wound":{"on":0,"note":""},"neuro":{"on":0,"note":""},"nutr":{"on":0,"note":""}}'::jsonb;

-- ============================================================== R
ALTER TABLE report RENAME COLUMN call_params TO call;
ALTER TABLE report RENAME COLUMN rec_flags   TO reco;

-- recommendation flags: legacy free-key flags/notes -> client { pend, wait, edu }.
-- The legacy code never fixed key names, so anything unrecognised is dropped.
UPDATE report SET reco = jsonb_build_object(
  'pend', jsonb_build_object('on', (CASE WHEN ((reco->'flags'->>'pend') IS NOT NULL AND (reco->'flags'->>'pend')::boolean) OR ((reco->'flags'->>'pending') IS NOT NULL AND (reco->'flags'->>'pending')::boolean) THEN 1 ELSE 0 END),
                               'note', COALESCE(reco->'notes'->>'pend', reco->'notes'->>'pending', '')),
  'wait', jsonb_build_object('on', (CASE WHEN (reco->'flags'->>'wait')::boolean THEN 1 ELSE 0 END),
                               'note', COALESCE(reco->'notes'->>'wait', '')),
  'edu',  jsonb_build_object('on', (CASE WHEN ((reco->'flags'->>'edu') IS NOT NULL AND (reco->'flags'->>'edu')::boolean) OR ((reco->'flags'->>'education') IS NOT NULL AND (reco->'flags'->>'education')::boolean) THEN 1 ELSE 0 END),
                               'note', COALESCE(reco->'notes'->>'edu', reco->'notes'->>'education', ''))
);
ALTER TABLE report ALTER COLUMN reco SET DEFAULT
  '{"pend":{"on":0,"note":""},"wait":{"on":0,"note":""},"edu":{"on":0,"note":""}}'::jsonb;

-- ============================================================== lifecycle
-- Content is frozen once the handing-over nurse has signed. The only allowed
-- moves are SIGNED_OUT -> LOCKED (identical content) and SIGNED_OUT -> DRAFT
-- (return-for-correction, also identical content: only flags may change).
CREATE OR REPLACE FUNCTION report_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  skip text[] := ARRAY['status', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reports cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'DRAFT' THEN
    RETURN NEW;                                   -- drafts are freely editable
  END IF;
  IF (to_jsonb(NEW) - skip) <> (to_jsonb(OLD) - skip) THEN
    RAISE EXCEPTION 'report content is frozen in state %', OLD.status
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (OLD.status = 'SIGNED_OUT' AND NEW.status IN ('LOCKED', 'DRAFT'))
     OR (OLD.status = 'LOCKED' AND NEW.status = 'LOCKED') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'illegal report transition % -> %', OLD.status, NEW.status
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

-- Signature: append-only, but an OUT signature may be voided exactly once
-- (return-for-correction), so the old row is kept as history and a fresh
-- signature can be written for the same (report, role).
ALTER TABLE signature ADD COLUMN voided_at timestamptz;
ALTER TABLE signature ADD COLUMN voided_by text REFERENCES app_user(id);
ALTER TABLE signature DROP CONSTRAINT IF EXISTS signature_report_id_role_key;
CREATE UNIQUE INDEX signature_active_unique ON signature(report_id, role) WHERE voided_at IS NULL;

CREATE OR REPLACE FUNCTION signature_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'DELETE on signature is not allowed (append-only table)'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (to_jsonb(OLD) - 'voided_at' - 'voided_by') = (to_jsonb(NEW) - 'voided_at' - 'voided_by')
     AND OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL THEN
    RETURN NEW;                                   -- one-way void only
  END IF;
  RAISE EXCEPTION 'signature is append-only (only a single void is allowed)'
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

DROP TRIGGER signature_append_only ON signature;
CREATE TRIGGER signature_guard BEFORE UPDATE OR DELETE ON signature
  FOR EACH ROW EXECUTE FUNCTION signature_guard();

-- Return-for-correction requests keep the reason (PHI is allowed here, unlike
-- the audit trail) and are append-only.
CREATE TABLE correction (
  id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  report_id  text NOT NULL REFERENCES report(id),
  user_id    text NOT NULL REFERENCES app_user(id),
  reason     text NOT NULL CHECK (length(btrim(reason)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX correction_report_idx ON correction(report_id);
CREATE TRIGGER correction_append_only BEFORE UPDATE OR DELETE ON correction
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
