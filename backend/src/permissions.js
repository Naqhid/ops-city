import {pool} from './db.js';

const DATA_PERMISSIONS = [
  'dashboard.view',
  'organizations.view', 'organizations.create', 'organizations.edit', 'organizations.archive', 'organizations.delete', 'organizations.history',
  'users.view', 'users.create', 'users.edit', 'users.deactivate', 'users.reset_password', 'users.assign_roles',
  'roles.view', 'roles.create', 'roles.edit', 'roles.archive', 'roles.delete',
  'buildings.view', 'buildings.create', 'buildings.edit', 'buildings.archive', 'buildings.delete', 'buildings.documents', 'buildings.history',
  'floors_units.view', 'floors_units.create', 'floors_units.edit', 'floors_units.archive', 'floors_units.delete',
  'building_leases.view', 'building_leases.create', 'building_leases.edit', 'building_leases.payment', 'building_leases.invoice', 'building_leases.renew', 'building_leases.close_out',
  'expenses.view', 'expenses.create', 'expenses.edit', 'expenses.payment', 'expenses.invoice', 'expenses.delete',
  'tenants.view', 'tenants.create', 'tenants.edit', 'tenants.archive', 'tenants.close_out', 'tenants.documents', 'tenants.history',
  'tenant_leases.view', 'tenant_leases.create', 'tenant_leases.edit', 'tenant_leases.payment', 'tenant_leases.invoice', 'tenant_leases.renew', 'tenant_leases.close_out',
  'agreements.view', 'agreements.edit_templates', 'agreements.generate', 'agreements.download', 'agreements.email',
  'reports.view', 'reports.export',
  'notifications.view', 'notifications.manage',
  'finance.view', 'finance.post',
];

const READ_ONLY = DATA_PERMISSIONS.filter(key => key.endsWith('.view'));
const ORGANIZATION_DATA = DATA_PERMISSIONS.filter(key =>
  !key.startsWith('organizations.') && !key.startsWith('users.') && !key.startsWith('roles.')
);

export const permissionCatalog = DATA_PERMISSIONS;

export const defaultPermissionsForRole = role => {
  if (role === 'admin') return ['*'];
  if (role === 'org_admin') return [
    ...ORGANIZATION_DATA,
    'organizations.view', 'roles.view', 'users.view', 'users.create', 'users.edit', 'users.deactivate', 'users.reset_password', 'users.assign_roles',
  ];
  if (role === 'manager') return ORGANIZATION_DATA;
  if (role === 'viewer') return READ_ONLY;
  return [];
};

export async function permissionsForUser(user) {
  const sourceRoles = Array.isArray(user.roles) ? user.roles : [user.role];
  const roles = [...new Set(sourceRoles.filter(Boolean))];
  if (!roles.length) return [];
  const [rows] = await pool.query(
    `SELECT r.name, p.permission_key FROM app_roles r
     LEFT JOIN app_role_permissions p ON p.role_id = r.id
     WHERE r.name IN (?) AND r.is_active = 1`,
    [roles]
  );
  const permissionsByRole = new Map(roles.map(role => [role, []]));
  for (const row of rows) {
    if (row.permission_key) permissionsByRole.get(row.name)?.push(row.permission_key);
  }
  const permissions = new Set();
  for (const role of roles) {
    const assigned = permissionsByRole.get(role) || [];
    for (const permission of assigned.length ? assigned : defaultPermissionsForRole(role)) permissions.add(permission);
  }
  return [...permissions];
}

export function hasPermission(permissions, key) {
  const [area, action] = key.split('.');
  return permissions.includes('*') || permissions.includes(key) ||
    permissions.includes(`${area}.*`) || permissions.includes(`*.${action}`);
}

export function requirePermission(key) {
  return async (req, res, next) => {
    try {
      const permissions = await permissionsForUser(req.user);
      if (!hasPermission(permissions, key)) {
        return res.status(403).json({error: 'You do not have permission to perform this action'});
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export async function appendActivity(connection, {organizationId, entityType, entityId, action, changes, user}) {
  await connection.query(
    `INSERT INTO ActivityLog
     (OrganizationID, EntityType, EntityID, Action, Changes, ActorID, ActorEmail)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId ?? null,
      entityType,
      String(entityId),
      action,
      changes == null ? null : JSON.stringify(changes),
      user?.id ?? null,
      user?.email ?? 'unknown',
    ]
  );
}
