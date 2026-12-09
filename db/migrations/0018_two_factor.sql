ALTER TABLE `users` ADD `totpSecret` varchar(255);--> statement-breakpoint
ALTER TABLE `users` ADD `totpEnabledAt` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `totpLastStep` bigint;--> statement-breakpoint
ALTER TABLE `users` ADD `totpRecoveryCodes` text;