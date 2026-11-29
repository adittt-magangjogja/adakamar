CREATE TABLE `coupon_redemptions` (
  `id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  `coupon_id` INTEGER NOT NULL,
  `user_id` INTEGER NOT NULL,
  `transaction_id` INTEGER,
  `used_at` INTEGER NOT NULL,
  FOREIGN KEY (`coupon_id`) REFERENCES `coupons` (`id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  FOREIGN KEY (`transaction_id`) REFERENCES `payment_transactions` (`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coupon_redemptions_coupon_id_user_id_unique` ON `coupon_redemptions` (`coupon_id`, `user_id`);
