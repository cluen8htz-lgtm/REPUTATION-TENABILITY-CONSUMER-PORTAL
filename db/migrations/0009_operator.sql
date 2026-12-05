CREATE TABLE `operatorNotes` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`exhibitId` bigint unsigned NOT NULL,
	`injury` enum('yes','no','unsure'),
	`injuryNote` text,
	`hintAccepted` boolean NOT NULL DEFAULT false,
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `operatorNotes_id` PRIMARY KEY(`id`),
	CONSTRAINT `operatorNotes_exhibitId_unique` UNIQUE(`exhibitId`)
);
--> statement-breakpoint
CREATE TABLE `operatorState` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`lastBackupAt` timestamp,
	CONSTRAINT `operatorState_id` PRIMARY KEY(`id`),
	CONSTRAINT `operatorState_userId_unique` UNIQUE(`userId`)
);
