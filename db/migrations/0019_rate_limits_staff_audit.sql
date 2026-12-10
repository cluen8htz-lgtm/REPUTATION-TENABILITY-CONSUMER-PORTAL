CREATE TABLE `rateLimits` (
	`bucket` varchar(191) NOT NULL,
	`count` int NOT NULL,
	`resetAt` bigint NOT NULL,
	CONSTRAINT `rateLimits_bucket` PRIMARY KEY(`bucket`)
);
--> statement-breakpoint
CREATE TABLE `staffAuditLog` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`staffId` bigint unsigned NOT NULL,
	`action` varchar(60) NOT NULL,
	`clientId` bigint unsigned,
	`targetType` varchar(40),
	`targetId` bigint unsigned,
	`detail` varchar(500),
	`ip` varchar(64),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `staffAuditLog_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `staffAuditLog_createdAt_idx` ON `staffAuditLog` (`createdAt`);--> statement-breakpoint
CREATE INDEX `staffAuditLog_clientId_idx` ON `staffAuditLog` (`clientId`);