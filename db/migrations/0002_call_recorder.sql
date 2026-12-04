CREATE TABLE `callRecordings` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`callLogId` bigint unsigned,
	`callSid` varchar(64) NOT NULL,
	`recordingSid` varchar(64),
	`fromNumber` varchar(20) NOT NULL,
	`status` enum('waiting','recording','processing','ready','failed','not_recorded') NOT NULL DEFAULT 'waiting',
	`announcedAt` timestamp,
	`durationSec` int,
	`fileKey` varchar(700),
	`size` int,
	`transcriptStatus` enum('none','pending','ready','failed') NOT NULL DEFAULT 'none',
	`transcriptSid` varchar(64),
	`transcript` text,
	`transcriptCheckedAt` timestamp,
	`title` varchar(255),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `callRecordings_id` PRIMARY KEY(`id`),
	CONSTRAINT `callRecordings_callSid_unique` UNIQUE(`callSid`),
	CONSTRAINT `callRecordings_recordingSid_unique` UNIQUE(`recordingSid`)
);
--> statement-breakpoint
CREATE TABLE `recorderPhones` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`phone` varchar(20) NOT NULL,
	`consentAcknowledgedAt` timestamp NOT NULL DEFAULT (now()),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `recorderPhones_id` PRIMARY KEY(`id`),
	CONSTRAINT `recorderPhones_phone_unique` UNIQUE(`phone`)
);
