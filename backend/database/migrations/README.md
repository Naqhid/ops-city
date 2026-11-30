# CityApp database migrations

Your existing MySQL database created from `Avion.sql` is the source of truth. Do not re-import or replace it.

Migration `005_roles_permissions_activity.sql` adds the role-permission assignments, role archive state, organization subscription status, and append-only activity log required by the master setup pages. It preserves existing users, roles, and business records.

Migration `006_property_workflows.sql` adds new tables for versioned property leases, lease schedules/payments, and building expenses/payments. These tables do not overwrite or migrate legacy rows. Back up the database before applying it; keep the new tables if the workflow API has written any records.

Migration `007_tenant_profile_fields.sql` adds optional identity/contact and prior-tenancy fields to the existing `Tenant` table. Existing tenant rows are retained and the added values start as `NULL`.

Migration `012_building_profile_details.sql` adds organization-scoped ownership, valuation, utility responsibility, extended building type/status, and location/construction details used by the React building profile. Apply it through the explicit migration runner before using those profile fields.

Migration `013_floor_unit_profile_fields.sql` adds floor descriptions and unit area, availability status, and comments used by the React floor/unit editor. Apply it through the explicit migration runner before saving those fields.

Migration `014_building_document_versions.sql` adds building-document descriptions, effective/expiry dates, related-record links, visibility, retained versions, and archive state. Apply it through the explicit migration runner before using document metadata and replacement versions.

Migration `015_tenant_document_versions.sql` adds tenant-document descriptions, effective/expiry dates, visibility, retained versions, and archive state.

Review the live schema and migration history, then back up the database before applying any migration. The `ALTER TABLE` statements are intentionally applied only by the explicit migration runner, not at server startup. The runner applies every numbered migration missing from `migration_history`, including earlier migrations; do not assume it will run only 005–007. Before a rollback, retain any records written to the new tables and activity log. Drop added tables/columns only after confirming the application no longer depends on them.
