ALTER TABLE "login_attempts" ADD COLUMN "device_hash" text;--> statement-breakpoint
CREATE INDEX "login_attempts_email_device_idx" ON "login_attempts" USING btree ("email","device_hash","created_at");--> statement-breakpoint
-- Audit integrity: audit_logs is append-only at the database layer.
-- INSERT is allowed. UPDATE is refused except the one change PostgreSQL itself
-- makes when an actor's user row is deleted (actor_user_id -> NULL via the
-- ON DELETE SET NULL foreign key); every other column must stay identical.
-- DELETE is refused outright, including cascades from a deleted organization:
-- removing a tenant's audit history is a deliberate DBA operation (disable the
-- trigger as the table owner), never something the application can do.
-- TRUNCATE is not a row operation and is unaffected (test databases use it);
-- production must not grant TRUNCATE to the application role.
CREATE OR REPLACE FUNCTION talyx_audit_logs_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'audit_logs is append-only: DELETE is not permitted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.actor_user_id IS NULL AND OLD.actor_user_id IS NOT NULL
     AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only: UPDATE is not permitted' USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_logs_append_only ON "audit_logs";--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION talyx_audit_logs_append_only();
