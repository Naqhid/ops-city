-- Tenant identity/contact fields that have no column in the legacy Tenant table.
-- The Tenant table is already at MySQL's row-size limit, so these live in a 1:1 side table.
-- Additive only: existing tenant rows are untouched. Rollback: DROP TABLE TenantProfileDetails.

CREATE TABLE IF NOT EXISTS `TenantProfileDetails` (
  `TenantID` INT NOT NULL,
  `OrganizationID` INT NULL,
  `Nationality` VARCHAR(80) NULL,
  `Gender` VARCHAR(20) NULL,
  `DateOfBirth` DATE NULL,
  `MaritalStatus` VARCHAR(20) NULL,
  `CompanyContact` VARCHAR(100) NULL,
  `UtilitiesResponsibility` VARCHAR(40) NULL,
  `MaintenanceResponsibility` VARCHAR(40) NULL,
  `UpdatedBy` VARCHAR(254) NOT NULL,
  `UpdatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`TenantID`),
  KEY `idx_tenant_profile_org` (`OrganizationID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
