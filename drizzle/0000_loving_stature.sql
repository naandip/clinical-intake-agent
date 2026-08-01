CREATE TABLE `intake_fields` (
	`patient_id` text NOT NULL,
	`field_key` text NOT NULL,
	`section` text NOT NULL,
	`label` text NOT NULL,
	`value` text DEFAULT '' NOT NULL,
	`evidence` text DEFAULT '' NOT NULL,
	`certainty` text DEFAULT 'explicit' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`patient_id`, `field_key`),
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `patients` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text DEFAULT 'New patient' NOT NULL,
	`date_of_birth` text,
	`pronouns` text,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`urgency` text DEFAULT 'routine' NOT NULL,
	`primary_concern` text DEFAULT 'Intake in progress' NOT NULL,
	`summary` text DEFAULT 'Voice intake is still in progress.' NOT NULL,
	`suggested_specialty` text DEFAULT 'Primary care' NOT NULL,
	`routing_reason` text DEFAULT 'Awaiting a completed intake.' NOT NULL,
	`completed_fields` integer DEFAULT 0 NOT NULL,
	`total_fields` integer DEFAULT 16 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`started_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`completed_at` text
);
--> statement-breakpoint
CREATE TABLE `transcript_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`patient_id` text NOT NULL,
	`speaker` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
