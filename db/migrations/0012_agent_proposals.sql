CREATE TABLE `agentProposals` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`documentId` bigint unsigned,
	`kind` enum('note','sheet','case','tradeline','event') NOT NULL,
	`summary` varchar(600) NOT NULL,
	`payload` text NOT NULL,
	`status` enum('proposed','accepted','rejected','info') NOT NULL DEFAULT 'proposed',
	`error` varchar(500),
	`decidedBy` bigint unsigned,
	`decidedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `agentProposals_id` PRIMARY KEY(`id`)
);
