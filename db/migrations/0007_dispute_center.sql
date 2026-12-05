CREATE TABLE `disputeCases` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`furnisher` varchar(255) NOT NULL,
	`furnisherAddress` text,
	`accountLast4` varchar(40) NOT NULL,
	`playbook` enum('late_payments','charge_off','foreclosure','collection','other') NOT NULL DEFAULT 'late_payments',
	`items` text NOT NULL,
	`reportPulledDate` varchar(10),
	`dofd` varchar(10),
	`reportedBalance` int,
	`form1099` enum('none','1099-C','1099-A'),
	`form1099Date` varchar(10),
	`form1099Amount` int,
	`exhibitIds` text,
	`acceptedKeys` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `disputeCases_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `disputeRounds` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`userId` bigint unsigned NOT NULL,
	`disputeId` bigint unsigned NOT NULL,
	`kind` enum('bureau','furnisher_direct','escalation') NOT NULL,
	`bureau` enum('experian','equifax','transunion'),
	`approved` boolean NOT NULL DEFAULT false,
	`serviceEntryId` bigint unsigned,
	`mailedDate` varchar(10),
	`deliveredDate` varchar(10),
	`extended` boolean NOT NULL DEFAULT false,
	`result` enum('pending','deleted','corrected','verified','no_response','frivolous') NOT NULL DEFAULT 'pending',
	`resultDate` varchar(10),
	`noticesProduced` boolean NOT NULL DEFAULT false,
	`docsProduced` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `disputeRounds_id` PRIMARY KEY(`id`)
);
