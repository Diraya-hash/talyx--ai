CREATE TYPE "public"."token_kind" AS ENUM('invite', 'password_reset');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "competency_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"name_ar" text,
	"type" "competency_category" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"ip" text,
	"success" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "proficiency_levels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"level" integer NOT NULL,
	"label" text NOT NULL,
	"label_ar" text,
	"description" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rating_scales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_ar" text,
	"points" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" "token_kind" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "competencies" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "review_cycles" ADD COLUMN "rating_scale_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "user_agent" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "ip" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "competency_categories" ADD CONSTRAINT "competency_categories_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "proficiency_levels" ADD CONSTRAINT "proficiency_levels_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rating_scales" ADD CONSTRAINT "rating_scales_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "competency_categories_org_code_uq" ON "competency_categories" USING btree ("org_id","code");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_attempts_email_idx" ON "login_attempts" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_attempts_ip_idx" ON "login_attempts" USING btree ("ip","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "proficiency_levels_org_level_uq" ON "proficiency_levels" USING btree ("org_id","level");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_tokens_user_idx" ON "user_tokens" USING btree ("user_id","kind");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "competencies" ADD CONSTRAINT "competencies_category_id_competency_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."competency_categories"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "review_cycles" ADD CONSTRAINT "review_cycles_rating_scale_id_rating_scales_id_fk" FOREIGN KEY ("rating_scale_id") REFERENCES "public"."rating_scales"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- Backfill: one category per built-in type already in use, linked to existing competencies.
INSERT INTO "competency_categories" ("org_id", "code", "name", "type", "sort_order")
SELECT DISTINCT c."org_id", c."category"::text, initcap(c."category"::text), c."category",
  array_position(ARRAY['leadership','strategic','behavioral','technical','functional'], c."category"::text)
FROM "competencies" c
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "competencies" c SET "category_id" = cc."id"
FROM "competency_categories" cc
WHERE cc."org_id" = c."org_id" AND cc."code" = c."category"::text AND c."category_id" IS NULL;
--> statement-breakpoint
-- Backfill: default proficiency labels for every organization.
INSERT INTO "proficiency_levels" ("org_id", "level", "label")
SELECT o."id", l.level, l.label
FROM "organizations" o
CROSS JOIN (VALUES (1,'Awareness'),(2,'Developing'),(3,'Proficient'),(4,'Advanced'),(5,'Expert')) AS l(level, label)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Backfill: a default 5-point rating scale per organization, linked to its 5-point cycles.
INSERT INTO "rating_scales" ("org_id", "name", "points")
SELECT o."id", 'Standard 5-point',
  '[{"value":1,"label":"Unsatisfactory"},{"value":2,"label":"Needs improvement"},{"value":3,"label":"Meets expectations"},{"value":4,"label":"Exceeds expectations"},{"value":5,"label":"Outstanding"}]'::jsonb
FROM "organizations" o
WHERE NOT EXISTS (SELECT 1 FROM "rating_scales" r WHERE r."org_id" = o."id");
--> statement-breakpoint
UPDATE "review_cycles" rc SET "rating_scale_id" = rs."id"
FROM "rating_scales" rs
WHERE rs."org_id" = rc."org_id" AND rc."rating_scale_id" IS NULL AND rc."rating_scale_max" = 5;
