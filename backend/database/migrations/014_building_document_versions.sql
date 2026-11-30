-- Add searchable metadata and retained versioning to building documents.
ALTER TABLE `BuildingFile`
  ADD COLUMN `Description` TEXT NULL,
  ADD COLUMN `EffectiveDate` DATE NULL,
  ADD COLUMN `ExpiryDate` DATE NULL,
  ADD COLUMN `RelatedLeaseID` BIGINT NULL,
  ADD COLUMN `RelatedExpenseID` BIGINT NULL,
  ADD COLUMN `VisibilityLevel` VARCHAR(30) NOT NULL DEFAULT 'Organization',
  ADD COLUMN `Version` INT NOT NULL DEFAULT 1,
  ADD COLUMN `PreviousFileID` INT NULL,
  ADD COLUMN `IsArchived` TINYINT(1) NOT NULL DEFAULT 0,
  ADD KEY `idx_buildingfile_version` (`BuildingID`,`PreviousFileID`,`Version`),
  ADD KEY `idx_buildingfile_expiry` (`OrganizationID`,`ExpiryDate`);
