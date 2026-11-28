-- Add configurable role permissions and an append-only activity log.
-- Existing users, roles, and business records are preserved.

ALTER TABLE `app_roles`
  ADD COLUMN `is_active` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_system`;

ALTER TABLE `Organization`
  ADD COLUMN `SubscStatus` VARCHAR(20) NULL,
  ADD COLUMN `ArchiveReason` VARCHAR(500) NULL;

CREATE TABLE IF NOT EXISTS `app_role_permissions` (
  `role_id` INT NOT NULL,
  `permission_key` VARCHAR(100) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`role_id`, `permission_key`),
  CONSTRAINT `fk_app_role_permissions_role`
    FOREIGN KEY (`role_id`) REFERENCES `app_roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ActivityLog` (
  `ActivityID` BIGINT NOT NULL AUTO_INCREMENT,
  `OrganizationID` INT NULL,
  `EntityType` VARCHAR(80) NOT NULL,
  `EntityID` VARCHAR(100) NOT NULL,
  `Action` VARCHAR(40) NOT NULL,
  `Changes` JSON NULL,
  `ActorID` INT NULL,
  `ActorEmail` VARCHAR(254) NOT NULL,
  `CreatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`ActivityID`),
  KEY `idx_activity_org_entity` (`OrganizationID`, `EntityType`, `EntityID`),
  KEY `idx_activity_created` (`CreatedAt`),
  KEY `idx_activity_actor` (`ActorID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `app_role_permissions` (`role_id`, `permission_key`)
SELECT `id`, '*'
FROM `app_roles`
WHERE `name` = 'admin';
