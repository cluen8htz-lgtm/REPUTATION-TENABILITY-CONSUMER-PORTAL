CREATE TABLE `fcbaCaseInfo` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`defendant` varchar(255),
	`matter` varchar(255),
	`letterSeq` int NOT NULL DEFAULT 0,
	`numberSeq` int NOT NULL DEFAULT 0,
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fcbaCaseInfo_id` PRIMARY KEY(`id`),
	CONSTRAINT `fcbaCaseInfo_userId_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `fcbaViolationLog` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`violationDate` varchar(10) NOT NULL,
	`discoveryDate` varchar(10),
	`defendant` varchar(255) NOT NULL,
	`statute` varchar(255) NOT NULL,
	`basis` text NOT NULL,
	`solDeadline` varchar(10),
	`solRule` varchar(160) NOT NULL,
	`exhibitId` bigint unsigned,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fcbaViolationLog_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `series` enum('letter','number') DEFAULT 'letter' NOT NULL;--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `parentId` bigint unsigned;--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `addendumSeq` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `docDate` varchar(10);--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `source` varchar(255);--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `proves` text;--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `statute` varchar(255);--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `filingStatus` enum('filed','served','received') DEFAULT 'filed' NOT NULL;--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `storedAs` varchar(512);