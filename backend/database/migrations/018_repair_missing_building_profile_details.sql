-- Restore building profile details when the original migration was recorded as
-- applied but the table is missing from the database.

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
