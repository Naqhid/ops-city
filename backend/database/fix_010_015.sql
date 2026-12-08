-- One-off repair: applies only the missing parts of migrations 010-015, then records them.
-- Not a numbered migration; the runner ignores this file. Run manually, after a backup.
DROP PROCEDURE IF EXISTS fix_add_col;
DROP PROCEDURE IF EXISTS fix_add_idx;
DELIMITER //
CREATE PROCEDURE fix_add_col(IN tbl VARCHAR(64), IN col VARCHAR(64), IN def TEXT)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = tbl AND COLUMN_NAME = col) THEN
    SET @s = CONCAT('ALTER TABLE `', tbl, '` ADD COLUMN `', col, '` ', def);
    PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
    SELECT CONCAT('added column ', tbl, '.', col) AS fix;
  END IF;
END //
CREATE PROCEDURE fix_add_idx(IN tbl VARCHAR(64), IN idx VARCHAR(64), IN def TEXT)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = tbl AND INDEX_NAME = idx) THEN
    SET @s = CONCAT('ALTER TABLE `', tbl, '` ADD ', def);
    PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
    SELECT CONCAT('added index ', tbl, '.', idx) AS fix;
  END IF;
END //
DELIMITER ;

-- 010_document_delivery
CALL fix_add_col('InvoiceDocument', 'PdfData', 'LONGBLOB NULL');
CALL fix_add_col('InvoiceDocument', 'EmailError', 'VARCHAR(500) NULL');
CREATE TABLE IF NOT EXISTS `AgreementDocument` (
  `DocumentID` BIGINT NOT NULL AUTO_INCREMENT,
  `OrganizationID` INT NOT NULL,
  `AgreementID` INT NULL,
  `LeaseID` BIGINT NULL,
  `EntityType` VARCHAR(16) NOT NULL,
  `EntityID` VARCHAR(100) NOT NULL,
  `TemplateName` VARCHAR(150) NOT NULL,
  `TemplateContent` MEDIUMTEXT NOT NULL,
  `DocumentNumber` VARCHAR(40) NOT NULL,
  `PdfData` LONGBLOB NOT NULL,
  `CreatedBy` VARCHAR(254) NOT NULL,
  `CreatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`DocumentID`),
  UNIQUE KEY `uq_agreement_document_number` (`OrganizationID`, `DocumentNumber`),
  KEY `idx_agreement_document_entity` (`OrganizationID`, `EntityType`, `EntityID`),
  KEY `idx_agreement_document_lease` (`LeaseID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 011_bank_organization_scope
CALL fix_add_col('bank', 'OrganizationID', 'INT NULL AFTER `BankID`');
CALL fix_add_idx('bank', 'idx_bank_organization', 'KEY `idx_bank_organization` (`OrganizationID`)');

-- 012_building_profile_details
CREATE TABLE IF NOT EXISTS `BuildingProfileDetails` (
  `BuildingID` INT NOT NULL,
  `OrganizationID` INT NOT NULL,
  `BuildingType` VARCHAR(40) NOT NULL DEFAULT 'Residential',
  `OperationalStatus` VARCHAR(40) NOT NULL DEFAULT 'Active',
  `BuildingNumber` VARCHAR(40) NULL,
  `ZoneNumber` VARCHAR(40) NULL,
  `StreetNumber` VARCHAR(40) NULL,
  `ConstructionBlock` VARCHAR(80) NULL,
  `ConstructionSite` VARCHAR(80) NULL,
  `AreaUnit` VARCHAR(20) NOT NULL DEFAULT 'sq ft',
  `OwnershipType` VARCHAR(30) NOT NULL DEFAULT 'Owned',
  `OwnerID` INT NULL,
  `CurrentValue` DECIMAL(18,2) NULL,
  `ValueCurrency` VARCHAR(10) NOT NULL DEFAULT 'QAR',
  `ValuationDate` DATE NULL,
  `ElectricityResponsibility` VARCHAR(40) NULL,
  `WaterResponsibility` VARCHAR(40) NULL,
  `UtilitiesPaidBy` VARCHAR(120) NULL,
  `UpdatedBy` VARCHAR(254) NOT NULL,
  `UpdatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`BuildingID`),
  KEY `idx_building_profile_org` (`OrganizationID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 013_floor_unit_profile_fields
CALL fix_add_col('Floor', 'ProfileFloorDescription', 'TEXT NULL');
CALL fix_add_col('Unit', 'ProfileUnitArea', 'DECIMAL(12,2) NULL');
CALL fix_add_col('Unit', 'ProfileUnitStatus', "VARCHAR(40) NOT NULL DEFAULT 'Available'");
CALL fix_add_col('Unit', 'ProfileUnitComments', 'TEXT NULL');

-- 014_building_document_versions
CALL fix_add_col('BuildingFile', 'Description', 'TEXT NULL');
CALL fix_add_col('BuildingFile', 'EffectiveDate', 'DATE NULL');
CALL fix_add_col('BuildingFile', 'ExpiryDate', 'DATE NULL');
CALL fix_add_col('BuildingFile', 'RelatedLeaseID', 'BIGINT NULL');
CALL fix_add_col('BuildingFile', 'RelatedExpenseID', 'BIGINT NULL');
CALL fix_add_col('BuildingFile', 'VisibilityLevel', "VARCHAR(30) NOT NULL DEFAULT 'Organization'");
CALL fix_add_col('BuildingFile', 'Version', 'INT NOT NULL DEFAULT 1');
CALL fix_add_col('BuildingFile', 'PreviousFileID', 'INT NULL');
CALL fix_add_col('BuildingFile', 'IsArchived', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL fix_add_idx('BuildingFile', 'idx_buildingfile_version', 'KEY `idx_buildingfile_version` (`BuildingID`,`PreviousFileID`,`Version`)');
CALL fix_add_idx('BuildingFile', 'idx_buildingfile_expiry', 'KEY `idx_buildingfile_expiry` (`OrganizationID`,`ExpiryDate`)');

-- 015_tenant_document_versions
CALL fix_add_col('TenantAttachment', 'Description', 'TEXT NULL');
CALL fix_add_col('TenantAttachment', 'EffectiveDate', 'DATE NULL');
CALL fix_add_col('TenantAttachment', 'ExpiryDate', 'DATE NULL');
CALL fix_add_col('TenantAttachment', 'VisibilityLevel', "VARCHAR(30) NOT NULL DEFAULT 'Organization'");
CALL fix_add_col('TenantAttachment', 'Version', 'INT NOT NULL DEFAULT 1');
CALL fix_add_col('TenantAttachment', 'PreviousAttachmentID', 'INT NULL');
CALL fix_add_col('TenantAttachment', 'IsArchived', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL fix_add_idx('TenantAttachment', 'idx_tenantattachment_expiry', 'KEY `idx_tenantattachment_expiry` (`TenantID`, `ExpiryDate`)');
CALL fix_add_idx('TenantAttachment', 'idx_tenantattachment_version', 'KEY `idx_tenantattachment_version` (`TenantID`, `PreviousAttachmentID`, `Version`)');

-- 010 unique key last: it fails if duplicate reminder rows already exist.
CALL fix_add_idx('Reminder', 'uq_reminder_entity_type', 'UNIQUE KEY `uq_reminder_entity_type` (`OrganizationID`, `ReminderType`, `EntityType`, `EntityID`)');

INSERT IGNORE INTO migration_history (name) VALUES
  ('010_document_delivery.sql'),
  ('011_bank_organization_scope.sql'),
  ('012_building_profile_details.sql'),
  ('013_floor_unit_profile_fields.sql'),
  ('014_building_document_versions.sql'),
  ('015_tenant_document_versions.sql');

DROP PROCEDURE IF EXISTS fix_add_col;
DROP PROCEDURE IF EXISTS fix_add_idx;
