# CityApp database migrations

Your existing MySQL database created from `Avion.sql` is the source of truth. Do not re-import or replace it.

Migration `005_roles_permissions_activity.sql` adds the role-permission assignments, role archive state, organization subscription status, and append-only activity log required by the master setup pages. It preserves existing users, roles, and business records.

Migration `006_property_workflows.sql` adds new tables for versioned property leases, lease schedules/payments, and building expenses/payments. These tables do not overwrite or migrate legacy rows. Back up the database before applying it; keep the new tables if the workflow API has written any records.

Review the live schema and back up the database before applying this migration. The `ALTER TABLE` statements are intentionally applied only by the explicit migration runner, not at server startup. To roll back, first export or retain the activity and permission data; then drop `app_role_permissions` and `ActivityLog`, drop `Organization.SubscStatus` and `app_roles.is_active`. Do not drop these tables or columns if the application has begun using them.
