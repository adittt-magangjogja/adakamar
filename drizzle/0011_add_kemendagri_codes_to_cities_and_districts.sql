ALTER TABLE `cities` ADD COLUMN `code` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `cities_code_unique` ON `cities` (`code`);
--> statement-breakpoint
ALTER TABLE `districts` ADD COLUMN `code` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `districts_code_unique` ON `districts` (`code`);
