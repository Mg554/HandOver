-- Defense in depth: even a buggy or compromised application role cannot rewrite history.

CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed (append-only table)', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE TRIGGER audit_event_append_only BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER signature_append_only BEFORE UPDATE OR DELETE ON signature
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER addendum_append_only BEFORE UPDATE OR DELETE ON addendum
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Reports: content is frozen once the handing-over nurse has signed.
-- The only change allowed after DRAFT is SIGNED_OUT -> LOCKED with identical content.
CREATE FUNCTION report_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  skip text[] := ARRAY['status', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reports cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'DRAFT' THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'SIGNED_OUT' AND NEW.status = 'LOCKED'
     AND (to_jsonb(NEW) - skip) = (to_jsonb(OLD) - skip) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'report % is frozen (status %)', OLD.id, OLD.status
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE TRIGGER report_freeze_trg BEFORE UPDATE OR DELETE ON report
  FOR EACH ROW EXECUTE FUNCTION report_freeze();
