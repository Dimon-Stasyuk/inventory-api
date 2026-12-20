CREATE TABLE `movement_changes` (
	`id` integer PRIMARY KEY NOT NULL,
	`movement_id` integer NOT NULL,
	`old_quantity` integer NOT NULL,
	`new_quantity` integer NOT NULL,
	`employee_id` integer NOT NULL,
	`changed_at` integer NOT NULL,
	FOREIGN KEY (`movement_id`) REFERENCES `movements`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `movement_changes_movement_id_index` ON `movement_changes` (`movement_id`);