CREATE TABLE `serviceRegister` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`letter` varchar(255) NOT NULL,
	`letterType` enum('fcba_billing_error','fcra_bureau','furnisher_direct','ucc_9210','fl_77211','fdcpa_validation','other') NOT NULL DEFAULT 'other',
	`addressee` varchar(500) NOT NULL,
	`trackingNumber` varchar(30) NOT NULL,
	`mailedDate` varchar(10),
	`addons` varchar(120) NOT NULL DEFAULT 'return_receipt',
	`status` enum('label_created','in_possession','in_transit','delivered','return_receipt','held','notice_left','returned','no_such_number') NOT NULL DEFAULT 'label_created',
	`statusAt` varchar(16),
	`deliveredDate` varchar(10),
	`letterExhibitId` bigint unsigned,
	`deliveryExhibitId` bigint unsigned,
	`receiptExhibitId` bigint unsigned,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `serviceRegister_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `fcbaStatements` ADD `subSeq` int DEFAULT 0 NOT NULL;