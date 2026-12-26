CREATE TYPE "public"."hour_operation_kind" AS ENUM('MOVEMENT', 'CREDIT_RESET');--> statement-breakpoint
CREATE TABLE "hour_operation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text NOT NULL,
	"kind" "hour_operation_kind" NOT NULL,
	"client_key" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hour_operation_fingerprint_check" CHECK ("hour_operation"."fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "hour_movement" ADD COLUMN "operation_id" uuid;--> statement-breakpoint
ALTER TABLE "hour_operation" ADD CONSTRAINT "hour_operation_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hour_operation_actor_kind_client_key_unique" ON "hour_operation" USING btree ("actor_id","kind","client_key");--> statement-breakpoint
ALTER TABLE "hour_movement" ADD CONSTRAINT "hour_movement_operation_id_hour_operation_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."hour_operation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hour_movement_operation_idx" ON "hour_movement" USING btree ("operation_id");