DELETE FROM `user_roles` WHERE `role` = 'mitra';
--> statement-breakpoint
DELETE FROM `settings` WHERE `key` IN ('komisi_jasa_persen', 'harga_promo_jasa_30');
