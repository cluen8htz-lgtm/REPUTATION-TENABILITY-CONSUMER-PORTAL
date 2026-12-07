ALTER TABLE `courtCases` ADD `originalCreditor` varchar(255);--> statement-breakpoint
ALTER TABLE `courtCases` ADD `accountType` varchar(80);--> statement-breakpoint
ALTER TABLE `courtCases` ADD `chargeOffDate` varchar(10);--> statement-breakpoint
ALTER TABLE `courtCases` ADD `lastPaymentDate` varchar(10);--> statement-breakpoint
ALTER TABLE `courtCases` ADD `allegedBalance` int;--> statement-breakpoint
ALTER TABLE `courtCases` ADD `courtLevel` varchar(20);--> statement-breakpoint
ALTER TABLE `courtCases` ADD `helpRequestedAt` timestamp;