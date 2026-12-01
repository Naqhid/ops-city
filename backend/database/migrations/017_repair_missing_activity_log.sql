-- Restore the activity log when its original migration was recorded as applied
-- but the table is missing from the database.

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