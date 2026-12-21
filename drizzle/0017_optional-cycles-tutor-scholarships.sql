CREATE TABLE "tutor_scholarship_reference" (
	"tutor_id" uuid NOT NULL,
	"scholarship_reference_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tutor_scholarship_reference_pk" PRIMARY KEY("tutor_id","scholarship_reference_id")
);
--> statement-breakpoint
ALTER TABLE "activity" ALTER COLUMN "cycle_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hour_movement" ALTER COLUMN "cycle_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "schedule_plan" ALTER COLUMN "cycle_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tutor_scholarship_reference" ADD CONSTRAINT "tutor_scholarship_reference_tutor_id_tutor_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutor"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_scholarship_reference" ADD CONSTRAINT "tutor_scholarship_reference_scholarship_reference_id_scholarship_reference_id_fk" FOREIGN KEY ("scholarship_reference_id") REFERENCES "public"."scholarship_reference"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tutor_scholarship_reference_ref_idx" ON "tutor_scholarship_reference" USING btree ("scholarship_reference_id");--> statement-breakpoint
CREATE UNIQUE INDEX "schedule_plan_active_regular_unscoped_unique" ON "schedule_plan" USING btree ("kind") WHERE "schedule_plan"."kind" = 'REGULAR' AND "schedule_plan"."status" = 'ACTIVE' AND "schedule_plan"."cycle_id" IS NULL;--> statement-breakpoint
INSERT INTO "tutor_scholarship_reference" ("tutor_id", "scholarship_reference_id", "created_at")
SELECT DISTINCT ON ("tutor_id", "scholarship_reference_id")
  "tutor_id",
  "scholarship_reference_id",
  COALESCE("created_at", now())
FROM "tutor_cycle_membership"
WHERE "scholarship_reference_id" IS NOT NULL
ORDER BY "tutor_id", "scholarship_reference_id", "created_at" ASC
ON CONFLICT ("tutor_id", "scholarship_reference_id") DO NOTHING;
