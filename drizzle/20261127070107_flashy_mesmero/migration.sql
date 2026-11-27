CREATE TYPE "status" AS ENUM('CLOCKED_IN', 'CLOCKED_OUT', 'MISSING_CLOCK_OUT', 'EXCUSED');--> statement-breakpoint
CREATE TYPE "action" AS ENUM('BOOTSTRAP_ADMIN', 'CREATE_ADMIN', 'UPDATE_GEOFENCE', 'ENROLL_FACE', 'DELETE_FACE', 'OVERRIDE_ATTENDANCE', 'EXPORT_CSV');--> statement-breakpoint
CREATE TYPE "overtime_approval_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'NONE');--> statement-breakpoint
CREATE TYPE "punch_source" AS ENUM('FACE_KIOSK', 'FACE_PERSONAL', 'ADMIN_MANUAL');--> statement-breakpoint
CREATE TYPE "punctuality" AS ENUM('ON_TIME', 'LATE', 'EARLY');--> statement-breakpoint
CREATE TYPE "role" AS ENUM('ADMIN', 'SUPER_ADMIN');--> statement-breakpoint
CREATE TABLE "adminSessions" (
	"id" text PRIMARY KEY,
	"admin_id" integer NOT NULL,
	"user_agent" text,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "admins" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "admins_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"email" text NOT NULL UNIQUE,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "role" DEFAULT 'SUPER_ADMIN'::"role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "attendanceLogs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "attendanceLogs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"employee_id" integer NOT NULL,
	"employee_shift_id" integer NOT NULL,
	"scheduled_start_utc" timestamp NOT NULL,
	"scheduled_end_utc" timestamp NOT NULL,
	"clock_in_at" timestamp,
	"clock_out_at" timestamp,
	"clock_in_lat" real,
	"clock_in_lng" real,
	"clock_in_distance_m" real,
	"clock_out_lat" real,
	"clock_out_lng" real,
	"clock_out_distance_m" real,
	"status" "status" NOT NULL,
	"punctuality" "punctuality" NOT NULL,
	"late_minutes" integer DEFAULT 0,
	"regular_minutes" integer DEFAULT 0,
	"raw_overtime_minutes" integer DEFAULT 0,
	"approved_overtime_minutes" integer DEFAULT 0,
	"overtime_status" "overtime_approval_status",
	"match_confidence" real,
	"punch_source" "punch_source",
	"admin_note" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "auditLogs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "auditLogs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"actor_admin_id" integer,
	"action" "action" NOT NULL,
	"target_type" text,
	"target_id" text,
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "employeeFaceEmbeddings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "employeeFaceEmbeddings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"employee_id" integer NOT NULL,
	"embedding" jsonb NOT NULL,
	"model_version" text NOT NULL,
	"sample_label" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "employeeShifts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "employeeShifts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"employee_id" integer NOT NULL,
	"shift_id" integer NOT NULL,
	"shift_date" text NOT NULL,
	"start_at_utc" timestamp NOT NULL,
	"end_at_utc" timestamp NOT NULL,
	"allow_overtime" boolean DEFAULT false,
	"max_overtime_minutes" integer DEFAULT 180,
	CONSTRAINT "employee_shifts_emp_shift_date_unique" UNIQUE("employee_id","shift_id","shift_date")
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "employees_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"employee_code" text NOT NULL UNIQUE,
	"name" text NOT NULL,
	"personal_token" text NOT NULL UNIQUE,
	"allow_offsite" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "officeSettings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "officeSettings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"office_name" text DEFAULT 'Main Office' NOT NULL,
	"latitude" real,
	"longitude" real,
	"radius_meters" integer DEFAULT 100,
	"max_gps_accuracy_meters" integer DEFAULT 100,
	"geofence_enabled" boolean DEFAULT true,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "shifts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shifts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"crosses_midnight" boolean DEFAULT false NOT NULL,
	"grace_late_minutes" integer DEFAULT 5 NOT NULL,
	"archived_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "adminSessions" ADD CONSTRAINT "adminSessions_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendanceLogs" ADD CONSTRAINT "attendanceLogs_employee_id_employees_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendanceLogs" ADD CONSTRAINT "attendanceLogs_employee_shift_id_employeeShifts_id_fkey" FOREIGN KEY ("employee_shift_id") REFERENCES "employeeShifts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "auditLogs" ADD CONSTRAINT "auditLogs_actor_admin_id_admins_id_fkey" FOREIGN KEY ("actor_admin_id") REFERENCES "admins"("id");--> statement-breakpoint
ALTER TABLE "employeeFaceEmbeddings" ADD CONSTRAINT "employeeFaceEmbeddings_employee_id_employees_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "employeeShifts" ADD CONSTRAINT "employeeShifts_employee_id_employees_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "employeeShifts" ADD CONSTRAINT "employeeShifts_shift_id_shifts_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE CASCADE;