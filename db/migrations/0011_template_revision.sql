CREATE TABLE `templateRevisions` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`title` varchar(255) NOT NULL,
	`kind` enum('bureau_dispute','furnisher_dispute','billing_error','validation','answer','complaint','motion','arbitration') NOT NULL,
	`original` mediumtext NOT NULL,
	`selections` text NOT NULL,
	`rejected` text,
	`log` text,
	`approvedAt` timestamp,
	`approvedText` mediumtext,
	`outputId` bigint unsigned,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `templateRevisions_id` PRIMARY KEY(`id`)
);
