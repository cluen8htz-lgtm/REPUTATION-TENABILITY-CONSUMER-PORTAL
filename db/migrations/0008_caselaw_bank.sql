CREATE TABLE `caselawEntries` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`data` text NOT NULL,
	`reviewed` boolean NOT NULL DEFAULT false,
	`reviewedAt` timestamp,
	`supersedesId` bigint unsigned,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `caselawEntries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `caselawUses` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`entryId` bigint unsigned NOT NULL,
	`quoteIndex` int NOT NULL DEFAULT 0,
	`exhibitId` bigint unsigned NOT NULL,
	`because` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `caselawUses_id` PRIMARY KEY(`id`)
);
