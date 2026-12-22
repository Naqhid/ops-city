-- Monthly maintenance, private parking and miscellaneous costs on tenant/building leases
-- (entered on the Create Tenant contract step, pre-filled from the unit's Active rent row).
-- Additive only: existing lease rows keep NULL. Rollback: ALTER TABLE PropertyLease DROP COLUMN ... for the three columns.

ALTER TABLE `PropertyLease`
  ADD COLUMN `MaintenanceCost` DECIMAL(18,2) NULL,
  ADD COLUMN `PrivParkingCost` DECIMAL(18,2) NULL,
  ADD COLUMN `MiscCost` DECIMAL(18,2) NULL;
