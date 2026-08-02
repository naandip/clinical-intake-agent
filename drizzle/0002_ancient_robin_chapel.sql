CREATE TABLE `clinician_records` (
	`patient_id` text PRIMARY KEY NOT NULL,
	`clinician_notes` text DEFAULT '' NOT NULL,
	`prescription` text DEFAULT '' NOT NULL,
	`seen_at` text,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
