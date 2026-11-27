ALTER TABLE `owner_profiles` DROP COLUMN `agent_id`;
--> statement-breakpoint
ALTER TABLE `properties` DROP COLUMN `agent_id`;
--> statement-breakpoint
ALTER TABLE `revenue_shares` DROP COLUMN `agent_id`;
--> statement-breakpoint
ALTER TABLE `revenue_shares` DROP COLUMN `agent_percent`;
--> statement-breakpoint
ALTER TABLE `revenue_shares` DROP COLUMN `agent_amount`;
--> statement-breakpoint
DELETE FROM `user_roles` WHERE `role` IN ('agen', 'finance');
--> statement-breakpoint
DELETE FROM `settings` WHERE `key` = 'bagi_hasil_agen_persen';
