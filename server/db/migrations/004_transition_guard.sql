-- 004_transition_guard.sql
-- Follow-up to 003 (001-003 are applied elsewhere and must never be edited).
--   (a) report transitions must be backed by the matching signature
--   (b) partial drafts: critical columns become nullable, checks allow NULL
--
-- Owner decisions: 4A (draft may be incomplete; signing is blocked until the
-- client's required fields are filled) and the state-machine hardening from S2.

-- ============================================================ (b) partial drafts
ALTER TABLE report ALTER COLUMN dx      DROP NOT NULL;
ALTER TABLE report ALTER COLUMN allergy DROP NOT NULL;
ALTER TABLE report ALTER COLUMN code    DROP NOT NULL;
ALTER TABLE report ALTER COLUMN tasks   DROP NOT NULL;
ALTER TABLE report ALTER COLUMN call    DROP NOT NULL;
ALTER TABLE report ALTER COLUMN hr      DROP NOT NULL;
ALTER TABLE report ALTER COLUMN bp      DROP NOT NULL;
ALTER TABLE report ALTER COLUMN rr      DROP NOT NULL;
ALTER TABLE report ALTER COLUMN spo2    DROP NOT NULL;
ALTER TABLE report ALTER COLUMN temp    DROP NOT NULL;

-- The strict checks stay, relaxed to "IS NULL OR valid" so a draft may be blank.
ALTER TABLE report DROP CONSTRAINT report_diagnosis_check;
ALTER TABLE report ADD  CONSTRAINT report_dx_check
  CHECK (dx IS NULL OR length(btrim(dx)) > 0);

ALTER TABLE report DROP CONSTRAINT report_allergy_check;
ALTER TABLE report ADD  CONSTRAINT report_allergy_check
  CHECK (allergy IS NULL OR length(btrim(allergy)) > 0);

ALTER TABLE report DROP CONSTRAINT report_code_values_check;
ALTER TABLE report ADD  CONSTRAINT report_code_values_check
  CHECK (code IS NULL OR code IN ('Full Code', 'DNR', 'DNI'));

ALTER TABLE report DROP CONSTRAINT report_tasks_check;
ALTER TABLE report ADD  CONSTRAINT report_tasks_check
  CHECK (tasks IS NULL OR length(btrim(tasks)) > 0);

ALTER TABLE report DROP CONSTRAINT report_call_params_check;
ALTER TABLE report ADD  CONSTRAINT report_call_check
  CHECK (call IS NULL OR length(btrim(call)) > 0);

ALTER TABLE report DROP CONSTRAINT report_hr_check;
ALTER TABLE report ADD  CONSTRAINT report_hr_check
  CHECK (hr IS NULL OR hr BETWEEN 0 AND 300);

ALTER TABLE report DROP CONSTRAINT report_sbp_check;
ALTER TABLE report ADD  CONSTRAINT report_bp_check
  CHECK (bp IS NULL OR bp BETWEEN 0 AND 350);

ALTER TABLE report DROP CONSTRAINT report_rr_check;
ALTER TABLE report ADD  CONSTRAINT report_rr_check
  CHECK (rr IS NULL OR rr BETWEEN 0 AND 100);

ALTER TABLE report DROP CONSTRAINT report_spo2_check;
ALTER TABLE report ADD  CONSTRAINT report_spo2_check
  CHECK (spo2 IS NULL OR spo2 BETWEEN 0 AND 100);

ALTER TABLE report DROP CONSTRAINT report_temp_check;
ALTER TABLE report ADD  CONSTRAINT report_temp_check
  CHECK (temp IS NULL OR temp BETWEEN 25 AND 45);

-- ============================================================ (a) transition guard
-- Content is frozen once a report has been signed, and never changes during a
-- transition out of DRAFT. Each move is backed by an active signature:
--   DRAFT       -> SIGNED_OUT : needs the OUT signature written by the hander-over
--   SIGNED_OUT  -> LOCKED     : needs the IN  signature written by the receiver
--   SIGNED_OUT  -> DRAFT      : return-for-correction (voids the OUT signature)
--   DRAFT       -> LOCKED     : always illegal (the two signatures can never exist)
CREATE OR REPLACE FUNCTION report_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  skip text[] := ARRAY['status', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reports cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF OLD.status <> 'DRAFT' OR NEW.status <> 'DRAFT' THEN
    IF (to_jsonb(NEW) - skip) <> (to_jsonb(OLD) - skip) THEN
      RAISE EXCEPTION 'report content is frozen in state %', OLD.status
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;

  IF OLD.status = 'DRAFT' AND NEW.status = 'DRAFT' THEN
    RETURN NEW;                                    -- drafts are freely editable
  END IF;

  IF OLD.status = 'DRAFT' AND NEW.status = 'SIGNED_OUT' THEN
    IF NOT EXISTS (SELECT 1 FROM signature
                    WHERE report_id = NEW.id AND role = 'OUT' AND voided_at IS NULL) THEN
      RAISE EXCEPTION 'DRAFT -> SIGNED_OUT requires an active OUT signature'
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'SIGNED_OUT' AND NEW.status = 'LOCKED' THEN
    IF NOT EXISTS (SELECT 1 FROM signature
                    WHERE report_id = NEW.id AND role = 'IN' AND voided_at IS NULL) THEN
      RAISE EXCEPTION 'SIGNED_OUT -> LOCKED requires an active IN signature'
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'SIGNED_OUT' AND NEW.status = 'DRAFT' THEN
    RETURN NEW;                                    -- return-for-correction
  END IF;

  IF OLD.status = 'LOCKED' AND NEW.status = 'LOCKED' THEN
    RETURN NEW;                                    -- content already checked unchanged
  END IF;

  -- includes DRAFT -> LOCKED
  RAISE EXCEPTION 'illegal report transition % -> %', OLD.status, NEW.status
    USING ERRCODE = 'integrity_constraint_violation';
END $$;
