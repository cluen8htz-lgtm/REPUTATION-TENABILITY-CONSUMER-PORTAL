ALTER TABLE `users` ADD `fileClosedAt` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `legalHold` boolean DEFAULT false NOT NULL;