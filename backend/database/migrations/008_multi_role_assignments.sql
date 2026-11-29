CREATE TABLE IF NOT EXISTS `app_user_roles` (
  `user_id` BIGINT UNSIGNED NOT NULL,
  `role_id` INT NOT NULL,
  `assigned_by` BIGINT UNSIGNED NULL,
  `assigned_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `role_id`),
  KEY `idx_app_user_roles_role` (`role_id`),
  CONSTRAINT `fk_app_user_roles_user`
    FOREIGN KEY (`user_id`) REFERENCES `app_users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_app_user_roles_role`
    FOREIGN KEY (`role_id`) REFERENCES `app_roles` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_app_user_roles_assigner`
    FOREIGN KEY (`assigned_by`) REFERENCES `app_users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `app_user_roles` (`user_id`, `role_id`)
SELECT u.`id`, r.`id`
FROM `app_users` u
JOIN `app_roles` r ON r.`name` = u.`role`;
