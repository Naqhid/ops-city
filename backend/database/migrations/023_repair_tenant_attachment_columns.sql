-- Ensure TenantAttachment has the document-version columns from 015. Needed when 015 was recorded as
-- applied before the table was (re)created by 014a. Each column is added only if it is missing.
-- Rollback: none needed; the columns are the same ones 015 adds.

SET @t = 'TenantAttachment';
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `Description` TEXT NULL', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'Description');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `EffectiveDate` DATE NULL', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'EffectiveDate');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `ExpiryDate` DATE NULL', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'ExpiryDate');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `VisibilityLevel` VARCHAR(30) NOT NULL DEFAULT ''Organization''', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'VisibilityLevel');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `Version` INT NOT NULL DEFAULT 1', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'Version');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `PreviousAttachmentID` INT NULL', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'PreviousAttachmentID');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
SET @add = (SELECT IF(COUNT(*) = 0, 'ALTER TABLE `TenantAttachment` ADD COLUMN `IsArchived` TINYINT(1) NOT NULL DEFAULT 0', 'DO 0') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @t AND COLUMN_NAME = 'IsArchived');
PREPARE s FROM @add; EXECUTE s; DEALLOCATE PREPARE s;
