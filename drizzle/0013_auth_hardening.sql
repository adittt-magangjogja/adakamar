CREATE UNIQUE INDEX `user_roles_user_id_role_unique` ON `user_roles` (`user_id`, `role`);
--> statement-breakpoint
ALTER TABLE `sessions` ADD COLUMN `expires_at` INTEGER;
--> statement-breakpoint
CREATE TABLE `auth_attempts` (
  `key` TEXT PRIMARY KEY NOT NULL,
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `window_start` INTEGER NOT NULL,
  `updated_at` INTEGER NOT NULL
);
