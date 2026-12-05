CREATE TABLE `intakeEvents` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`date` varchar(10) NOT NULL,
	`event` varchar(500) NOT NULL,
	`source` varchar(255),
	`statute` varchar(255),
	`exhibitId` bigint unsigned,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `intakeEvents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `intakeParams` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`data` text NOT NULL,
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `intakeParams_id` PRIMARY KEY(`id`),
	CONSTRAINT `intakeParams_userId_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `intakeSheets` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`exhibitId` bigint unsigned,
	`title` varchar(255),
	`data` text NOT NULL,
	`confirmed` boolean NOT NULL DEFAULT false,
	`confirmedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `intakeSheets_id` PRIMARY KEY(`id`)
);
