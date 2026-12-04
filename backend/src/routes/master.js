import {Router} from 'express';
import bcrypt from 'bcryptjs';
import {pool} from '../db.js';
import {requireAuth, requireRole, isPlatformAdmin} from '../middleware/auth.js';
import {appendActivity, defaultPermissionsForRole, hasPermission, permissionCatalog, permissionsForUser, requirePermission} from '../permissions.js';

// Master setup: organizations, roles and users. These drive row-level data isolation.
// Platform admin ('admin'): everything. Organization admin ('org_admin'): users of own organization only.
const router = Router();
router.use(requireAuth);
const bad = (msg, status = 400) => Object.assign(new Error(msg), {status});
const str = (v, max) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));
async function audit(req, entityType, entityId, action, changes, organizationId = null) {
  const conn = await pool.getConnection();
  try { await appendActivity(conn, {organizationId, entityType, entityId, action, changes, user: req.user}); }
  finally { conn.release(); }
}
const ORG_TEXT = ['Name', 'OrgCode', 'AddLine1', 'AddLine2', 'City', 'Country', 'PayFreq', 'Phone', 'Email', 'Website', 'pContactName', 'pContactEmail', 'pContactPhone', 'sContactName', 'sContactEmail', 'sContactPhone', 'Comments', 'Currency', 'SubscStatus', 'ArchiveReason'];
const ORG_DATES = ['StartDateSubsc', 'EndDateSubsc', 'SubscRenewDate'];
const ORG_NUMS = ['Pin', 'NoOfSubsYears', 'Status', 'SubAmount'];

/* ---------- Organizations ---------- */
router.get('/organizations', async (req, res, next) => { try {
  const admin = isPlatformAdmin(req.user);
  if (!admin && !req.user.organizationId) return res.json({data: [], total: 0, page: 1, limit: 10, totalPages: 0});
  const where = [], params = [];
  if (!admin) { where.push('OrganizationID = ?'); params.push(req.user.organizationId); }
  if (req.query.q) {
    where.push('(OrgCode LIKE ? OR Name LIKE ? OR AddLine1 LIKE ? OR City LIKE ? OR Country LIKE ? OR Phone LIKE ? OR Email LIKE ? OR CAST(Status AS CHAR) LIKE ?)');
    const value = `%${String(req.query.q).slice(0, 100)}%`;
    params.push(value, value, value, value, value, value, value, value);
  }
  // by default exclude archived (Status=2) unless caller asks to include them
  if (req.query.excludeArchived === '1') {
    where.push('Status != 2');
  }
  const whereClause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const [[{total}]] = await pool.query(`SELECT COUNT(*) AS total FROM Organization${whereClause}`, params);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 5), 20);
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const offset = (page - 1) * limit;
  const [rows] = await pool.query(`SELECT * FROM Organization${whereClause} ORDER BY OrganizationID DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
  res.json({data: rows, total: Number(total), page, limit, totalPages: Math.ceil(Number(total) / limit)});
} catch (e) { next(e); } });

function orgFields(body, isNew) {
  const out = {};
  for (const k of ORG_TEXT) if (body[k] !== undefined || isNew) out[k] = str(body[k], 500);
  for (const k of ORG_DATES) if (body[k]) { const d = new Date(body[k]); if (Number.isNaN(d.getTime())) throw bad(`${k} is not a valid date`); out[k] = d; } else if (body[k] === '' || body[k] === null) out[k] = null;
  for (const k of ORG_NUMS) if (body[k] !== undefined) { if (body[k] === '' || body[k] === null) out[k] = null; else if (Number.isFinite(Number(body[k]))) out[k] = Number(body[k]); else throw bad(`${k} must be a number`); }
  if (isNew && !out.Currency) out.Currency = 'QAR';
  if (isNew || body.Name !== undefined) if (!out.Name) throw bad('Organization name is required');
  const formFields = ['Name', 'AddLine1', 'City', 'Country', 'Currency', 'Phone', 'Email'];
  if (isNew || formFields.some(field => body[field] !== undefined)) {
    for (const field of formFields) if (!str(body[field], 500)) throw bad(`${field} is required`);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.Email)) throw bad('A valid organization email is required');
    if (out.Website) {
      let website;
      try { website = new URL(out.Website); } catch { throw bad('Website must be a valid URL'); }
      if (!['http:', 'https:'].includes(website.protocol)) throw bad('Website must use HTTP or HTTPS');
    }
  }
  if (out.SubscStatus && !['Active', 'Due soon', 'Expired', 'Cancelled'].includes(out.SubscStatus)) throw bad('Subscription status is invalid');
  if ((body.Status === 0 || body.Status === 2 || body.Status === '0' || body.Status === '2') && !str(body.ArchiveReason, 500)) throw bad('A reason is required to deactivate or archive an organization');
  if (out.SubAmount !== undefined && out.SubAmount !== null && out.SubAmount < 0) throw bad('Subscription amount cannot be negative');
  if (out.NoOfSubsYears !== undefined && out.NoOfSubsYears !== null && out.NoOfSubsYears < 0) throw bad('Subscription duration cannot be negative');
  if (out.StartDateSubsc && out.EndDateSubsc && out.EndDateSubsc <= out.StartDateSubsc) throw bad('Subscription end date must be after its start date');
  return out;
}
const COUNTRY_CODES = {
  'India': 'IND', 'Qatar': 'QAT', 'United Arab Emirates': 'UAE', 'Kuwait': 'KWT',
  'Saudi Arabia': 'SUA', 'Bahrain': 'BHN', 'Oman': 'OMN', 'United States of America': 'USA',
  'Singapore': 'SGN', 'Australia': 'AUS'
};

router.post('/organizations', requireRole('admin'), async (req, res, next) => { try {
  const f = orgFields(req.body || {}, true); f.DateCreated = new Date(); f.DateModified = new Date(); f.Createdby = req.user.email; f.Modifiedby = req.user.email;
  if (f.Status === undefined) f.Status = 1;
  // Check for duplicate Name or Email before insert
  const [dupCheck] = await pool.query('SELECT OrganizationID, Name, Email FROM Organization WHERE Name = ? OR Email = ?', [f.Name, f.Email]);
  if (dupCheck.length) {
    const dup = dupCheck[0];
    if (dup.Name === f.Name) throw bad(`An organization named "${f.Name}" already exists`, 409);
    throw bad(`The email "${f.Email}" is already used by another organization`, 409);
  }
  // OrgCode uniqueness check if provided
  if (f.OrgCode) {
    const [existing] = await pool.query('SELECT OrganizationID FROM Organization WHERE OrgCode = ?', [f.OrgCode]);
    if (existing.length) throw bad(`Organization code "${f.OrgCode}" is already in use`, 409);
  }
  const keys = Object.keys(f);
  const [r] = await pool.query(`INSERT INTO Organization (${keys.map(k => '`' + k + '`').join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map(k => f[k]));
  if (!f.OrgCode) {
    const countryCode = COUNTRY_CODES[f.Country] || 'ORG';
    const autoCode = `CA${countryCode}ORG${String(r.insertId).padStart(8, '0')}`;
    await pool.query('UPDATE Organization SET OrgCode = ? WHERE OrganizationID = ?', [autoCode, r.insertId]);
  }
  const [rows] = await pool.query('SELECT * FROM Organization WHERE OrganizationID = ?', [r.insertId]);
  await audit(req, 'organizations', r.insertId, 'create', {after: rows[0]}, r.insertId);
  res.status(201).json({data: rows[0]});
} catch (e) { next(e); } });
router.put('/organizations/:id', requireRole('admin'), async (req, res, next) => { try {
  const [before] = await pool.query('SELECT * FROM Organization WHERE OrganizationID = ?', [req.params.id]);
  if (!before.length) throw bad('Organization not found', 404);
  const f = orgFields(req.body || {}, false); f.DateModified = new Date(); f.Modifiedby = req.user.email;
  // Duplicate Name/Email check on edit (exclude self)
  if (f.Name || f.Email) {
    const checks = [];
    if (f.Name) checks.push(['Name', f.Name]);
    if (f.Email) checks.push(['Email', f.Email]);
    for (const [field, value] of checks) {
      const [dup] = await pool.query(`SELECT OrganizationID FROM Organization WHERE \`${field}\` = ? AND OrganizationID != ?`, [value, req.params.id]);
      if (dup.length) throw bad(`The ${field.toLowerCase()} "${value}" is already used by another organization`, 409);
    }
  }
  // OrgCode uniqueness check if being changed
  if (f.OrgCode && f.OrgCode !== before[0].OrgCode) {
    const [existing] = await pool.query('SELECT OrganizationID FROM Organization WHERE OrgCode = ? AND OrganizationID != ?', [f.OrgCode, req.params.id]);
    if (existing.length) throw bad(`Organization code "${f.OrgCode}" is already in use`, 409);
  }
  const keys = Object.keys(f);
  await pool.query(`UPDATE Organization SET ${keys.map(k => '`' + k + '` = ?').join(',')} WHERE OrganizationID = ?`, [...keys.map(k => f[k]), req.params.id]);
  const [rows] = await pool.query('SELECT * FROM Organization WHERE OrganizationID = ?', [req.params.id]);
  if (!rows.length) throw bad('Organization not found', 404);
  await audit(req, 'organizations', req.params.id, 'update', {before: before[0], after: rows[0]}, req.params.id);
  res.json({data: rows[0]});
} catch (e) { next(e); } });
router.delete('/organizations/:id', requireRole('admin'), async (req, res, next) => { try {
  const [before] = await pool.query('SELECT * FROM Organization WHERE OrganizationID = ?', [req.params.id]);
  if (!before.length) throw bad('Organization not found', 404);
  const dependencies = [
    ['users', 'app_users', 'organization_id'],
    ['buildings', 'Building', 'Organization_OrganizationID'],
    ['owners', 'Owner', 'OrganizationID'],
    ['investors', 'Invester', 'OrganizationID'],
    ['floors', 'Floor', 'OrganizationID'],
    ['units', 'Unit', 'OrganizationID'],
    ['tenants', 'Tenant', 'OrganizationID'],
    ['tenant rental rows', 'TenantRental', 'OrganizationID'],
    ['owner leases', 'UnitRent', 'OrganizationID'],
    ['expenses', 'Costing', 'OrganizationID'],
    ['building documents', 'BuildingFile', 'OrganizationID'],
    ['agreements', 'AgreementTemplate', 'OrganizationID'],
    ['financial records', 'InvestorRelation', 'OrganizationID'],
  ];
  const counts = await Promise.all(dependencies.map(async ([label, table, column]) => {
    const [rows] = await pool.query(`SELECT COUNT(*) count FROM \`${table}\` WHERE \`${column}\` = ?`, [req.params.id]);
    return {label, count: Number(rows[0].count)};
  }));
  const inUse = counts.filter(item => item.count > 0);
  if (inUse.length) throw bad(`Organization has dependent records: ${inUse.map(item => `${item.label} (${item.count})`).join(', ')}. Move or archive them first.`, 409);
  const [r] = await pool.query('DELETE FROM Organization WHERE OrganizationID = ?', [req.params.id]);
  if (!r.affectedRows) throw bad('Organization not found', 404);
  await audit(req, 'organizations', req.params.id, 'delete', {before: before[0]}, req.params.id);
  res.json({success: true});
} catch (e) { next(e); } });

/* ---------- Roles ---------- */
router.get('/roles', requireRole('admin', 'org_admin'), requirePermission('roles.view'), async (req, res, next) => { try {
  const [rows] = await pool.query(
    `SELECT r.id,r.name,r.description,r.is_system,r.is_active,MAX(a.CreatedAt) last_updated_at,MAX(a.ActorEmail) last_updated_by,
       COUNT(DISTINCT ur.user_id) assigned_users,
       (SELECT COUNT(*) FROM app_role_permissions p WHERE p.role_id = r.id) permission_count
     FROM app_roles r LEFT JOIN app_user_roles ur ON ur.role_id = r.id
     LEFT JOIN (SELECT EntityID,MAX(ActivityID) ActivityID FROM ActivityLog WHERE EntityType='roles' GROUP BY EntityID) latest ON latest.EntityID=CAST(r.id AS CHAR) COLLATE utf8mb4_unicode_ci
     LEFT JOIN ActivityLog a ON a.ActivityID=latest.ActivityID
     GROUP BY r.id ORDER BY r.id`
  );
  res.json({data: rows});
} catch (e) { next(e); } });
const roleName = v => { const n = str(v, 40).toLowerCase(); if (!/^[a-z][a-z0-9_]{1,39}$/.test(n)) throw bad('Role name must be 2-40 characters: lowercase letters, digits and underscores, starting with a letter'); return n; };
const rolePermissions = (value, allowWildcard = false) => {
  if (!Array.isArray(value) || !value.length) throw bad('Select at least one permission');
  const permissions = [...new Set(value)];
  if (permissions.includes('*')) {
    if (!allowWildcard || permissions.length !== 1) throw bad('One or more permissions are invalid');
    return permissions;
  }
  if (permissions.some(key => typeof key !== 'string' || !permissionCatalog.includes(key))) throw bad('One or more permissions are invalid');
  return permissions;
};
router.get('/roles/:id/permissions', requireRole('admin', 'org_admin'), requirePermission('roles.view'), async (req, res, next) => { try {
  const [roles] = await pool.query('SELECT id,name FROM app_roles WHERE id = ?', [req.params.id]);
  if (!roles.length) throw bad('Role not found', 404);
  const [assigned] = await pool.query('SELECT permission_key FROM app_role_permissions WHERE role_id = ? ORDER BY permission_key', [req.params.id]);
  res.json({data: assigned.length ? assigned.map(row => row.permission_key) : defaultPermissionsForRole(roles[0].name)});
} catch (e) { next(e); } });
router.put('/roles/:id/permissions', requireRole('admin'), async (req, res, next) => { try {
  const [roles] = await pool.query('SELECT id,name,is_system FROM app_roles WHERE id = ?', [req.params.id]);
  if (!roles.length) throw bad('Role not found', 404);
  const permissions = rolePermissions(req.body?.permissions, Boolean(roles[0].is_system && roles[0].name === 'admin'));
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM app_role_permissions WHERE role_id = ?', [req.params.id]);
    await conn.query('INSERT INTO app_role_permissions (role_id,permission_key) VALUES ?', [permissions.map(permission => [req.params.id, permission])]);
    await appendActivity(conn, {entityType: 'roles', entityId: req.params.id, action: 'permissions_updated', changes: {permissions}, user: req.user});
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.json({data: permissions});
} catch (e) { next(e); } });
router.post('/roles', requireRole('admin'), async (req, res, next) => { try {
  const name = roleName(req.body?.name), description = str(req.body?.description, 255) || null;
  const permissions = rolePermissions(req.body?.permissions);
  const conn = await pool.getConnection();
  let created;
  try {
    await conn.beginTransaction();
    const [r] = await conn.query('INSERT INTO app_roles (name,description,is_system) VALUES (?,?,0)', [name, description]);
    await conn.query('INSERT INTO app_role_permissions (role_id,permission_key) VALUES ?', [permissions.map(permission => [r.insertId, permission])]);
    const [rows] = await conn.query('SELECT id,name,description,is_system,is_active FROM app_roles WHERE id = ?', [r.insertId]);
    created = rows[0];
    await appendActivity(conn, {entityType: 'roles', entityId: r.insertId, action: 'create', changes: {after: created, permissions}, user: req.user});
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.status(201).json({data: created});
} catch (e) { next(e); } });
router.put('/roles/:id', requireRole('admin'), async (req, res, next) => { try {
  const [cur] = await pool.query('SELECT * FROM app_roles WHERE id = ?', [req.params.id]);
  if (!cur.length) throw bad('Role not found', 404);
  const name = req.body?.name !== undefined ? roleName(req.body.name) : cur[0].name;
  const active = req.body?.is_active === undefined ? cur[0].is_active : (req.body.is_active === false || req.body.is_active === 0 ? 0 : 1);
  const isBuiltInAdmin = Boolean(cur[0].is_system && cur[0].name === 'admin');
  if (isBuiltInAdmin && name !== cur[0].name) throw bad('The built-in admin role cannot be renamed', 409);
  if (isBuiltInAdmin && !active) throw bad('The built-in admin role cannot be archived', 409);
  const permissions = req.body?.permissions === undefined ? null : rolePermissions(req.body.permissions, isBuiltInAdmin);
  const conn = await pool.getConnection();
  let updated;
  try {
    await conn.beginTransaction();
    if (cur[0].is_active && !active) {
      const [assigned] = await conn.query('SELECT COUNT(*) count FROM app_user_roles WHERE role_id = ?', [req.params.id]);
      if (Number(assigned[0].count)) throw bad('Reassign users before archiving this role', 409);
    }
    await conn.query('UPDATE app_roles SET name = ?, description = ?, is_active = ? WHERE id = ?', [name, req.body?.description !== undefined ? str(req.body.description, 255) || null : cur[0].description, active, req.params.id]);
    if (name !== cur[0].name) await conn.query('UPDATE app_users SET role = ? WHERE role = ?', [name, cur[0].name]);
    if (permissions) {
      await conn.query('DELETE FROM app_role_permissions WHERE role_id = ?', [req.params.id]);
      await conn.query('INSERT INTO app_role_permissions (role_id,permission_key) VALUES ?', [permissions.map(permission => [req.params.id, permission])]);
    }
    const [rows] = await conn.query('SELECT id,name,description,is_system,is_active FROM app_roles WHERE id = ?', [req.params.id]);
    updated = rows[0];
    await appendActivity(conn, {entityType: 'roles', entityId: req.params.id, action: 'update', changes: {before: cur[0], after: updated, ...(permissions ? {permissions} : {})}, user: req.user});
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.json({data: updated});
} catch (e) { next(e); } });
router.delete('/roles/:id', requireRole('admin'), async (req, res, next) => { try {
  const [cur] = await pool.query('SELECT * FROM app_roles WHERE id = ?', [req.params.id]);
  if (!cur.length) throw bad('Role not found', 404);
  if (cur[0].is_system) throw bad('System roles cannot be deleted', 409);
  const [u] = await pool.query('SELECT COUNT(*) n FROM app_user_roles WHERE role_id = ?', [req.params.id]);
  if (u[0].n) throw bad('Role is assigned to users. Reassign them first.', 409);
  await pool.query('DELETE FROM app_roles WHERE id = ?', [req.params.id]);
  await audit(req, 'roles', req.params.id, 'delete', {before: cur[0]});
  res.json({success: true});
} catch (e) { next(e); } });

/* ---------- Users ---------- */
const USER_COLS = 'id,email,username,display_name,role,organization_id,is_active,created_at';
async function assignedRoleNames(userId, connection = pool) {
  const [rows] = await connection.query(
    `SELECT r.name FROM app_user_roles ur JOIN app_roles r ON r.id = ur.role_id
     WHERE ur.user_id = ? ORDER BY r.name`,
    [userId]
  );
  return rows.map(row => row.name);
}
async function hydrateUser(user, connection = pool) {
  const roles = await assignedRoleNames(user.id, connection);
  return {...user, roles: roles.length ? roles : [user.role]};
}
router.get('/users', requirePermission('users.view'), async (req, res, next) => { try {
  const admin = isPlatformAdmin(req.user);
  const [rows] = await pool.query(`SELECT ${USER_COLS} FROM app_users${admin ? '' : ' WHERE organization_id = ?'} ORDER BY id DESC`, admin ? [] : [req.user.organizationId]);
  const data = await Promise.all(rows.map(row => hydrateUser(row)));
  res.json({data});
} catch (e) { next(e); } });

// Validates role/organization against the caller's authority and returns the values to store.
async function resolveRoleOrg(req, requestedRoles, organizationId, connection = pool) {
  const admin = isPlatformAdmin(req.user);
  const roles = [...new Set(requestedRoles.map(value => str(value, 40).toLowerCase()).filter(Boolean))];
  if (!roles.length) throw bad('Assign at least one role');
  const [rows] = await connection.query('SELECT name,is_active FROM app_roles WHERE name IN (?) FOR UPDATE', [roles]);
  if (rows.length !== roles.length) throw bad('One or more selected roles do not exist');
  if (rows.some(row => !row.is_active)) throw bad('Archived roles cannot be assigned');
  if (!admin && roles.includes('admin')) throw bad('Only a platform admin can assign the admin role', 403);
  let org = admin ? (organizationId === '' || organizationId === undefined ? null : Number(organizationId)) : req.user.organizationId;
  if (roles.includes('admin')) org = null;
  else {
    if (!org) throw bad('Organization is required for this role');
    const [o] = await connection.query('SELECT 1 FROM Organization WHERE OrganizationID = ?', [org]);
    if (!o.length) throw bad('Organization not found');
  }
  return {roles, organizationId: org};
}
function checkPassword(p) { if (typeof p !== 'string' || p.length < 8 || p.length > 128) throw bad('Password must be 8-128 characters'); }
async function assertCanAssignRoles(req) {
  if (isPlatformAdmin(req.user)) return;
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, 'users.assign_roles')) throw bad('You do not have permission to assign roles', 403);
}
async function loadManageable(req, id) {
  const [rows] = await pool.query(`SELECT ${USER_COLS} FROM app_users WHERE id = ?`, [id]);
  const u = rows[0];
  const roles = u ? await assignedRoleNames(u.id) : [];
  // Out-of-scope users look like they do not exist.
  if (!u || (!isPlatformAdmin(req.user) && (u.organization_id !== req.user.organizationId || roles.includes('admin')))) throw bad('User not found', 404);
  return {...u, roles: roles.length ? roles : [u.role]};
}
router.post('/users', requirePermission('users.create'), async (req, res, next) => { try {
  const b = req.body || {}, email = str(b.email, 254).toLowerCase(), username = str(b.username, 80).toLowerCase() || email;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('A valid email is required');
  checkPassword(b.password);
  await assertCanAssignRoles(req);
  // Check for existing user before hashing to give a clear error
  const [existing] = await pool.query('SELECT id FROM app_users WHERE email = ? OR username = ?', [email, username]);
  if (existing.length) throw bad('A user with this email or username already exists', 409);
  const hash = await bcrypt.hash(b.password, 12);
  const conn = await pool.getConnection();
  let created;
  try {
    await conn.beginTransaction();
    const {roles, organizationId} = await resolveRoleOrg(req, Array.isArray(b.roles) ? b.roles : [b.role], b.organization_id, conn);
    const requestedPrimary = str(b.role, 40).toLowerCase();
    const primaryRole = roles.includes('admin') ? 'admin' : (roles.includes(requestedPrimary) ? requestedPrimary : roles[0]);
    const [r] = await conn.query(
      'INSERT INTO app_users (email,username,password_hash,display_name,role,organization_id,is_active) VALUES (?,?,?,?,?,?,?)',
      [email, username, hash, str(b.display_name, 160) || null, primaryRole, organizationId, b.is_active === false || b.is_active === 0 ? 0 : 1]
    );
    await conn.query(
      'INSERT INTO app_user_roles (user_id,role_id,assigned_by) SELECT ?,id,? FROM app_roles WHERE name IN (?)',
      [r.insertId, req.user.id, roles]
    );
    const [rows] = await conn.query(`SELECT ${USER_COLS} FROM app_users WHERE id = ?`, [r.insertId]);
    created = {...rows[0], roles};
    await appendActivity(conn, {organizationId, entityType: 'users', entityId: r.insertId, action: 'create', changes: {after: created}, user: req.user});
    await conn.commit();
  } catch (e) { await conn.rollback(); if (e.code === 'ER_DUP_ENTRY') throw bad('A user with this email or username already exists', 409); throw e; }
  finally { conn.release(); }
  res.status(201).json({data: created});
} catch (e) { next(e); } });
router.put('/users/:id', requirePermission('users.edit'), async (req, res, next) => { try {
  const cur = await loadManageable(req, req.params.id), b = req.body || {};
  const isSelf = String(cur.id) === String(req.user.id);
  const requestedRoles = Array.isArray(b.roles) ? b.roles : b.role !== undefined ? [b.role] : cur.roles;
  const normalizedRequested = [...new Set(requestedRoles.map(value => str(value, 40).toLowerCase()).filter(Boolean))];
  const assignmentsChanged = normalizedRequested.length !== cur.roles.length || normalizedRequested.some(role => !cur.roles.includes(role));
  if (isSelf && assignmentsChanged) throw bad('You cannot change your own role assignments', 409);
  if (isSelf && (b.is_active === false || b.is_active === 0)) throw bad('You cannot deactivate your own account', 409);
  if (assignmentsChanged) await assertCanAssignRoles(req);
  const nextActive = b.is_active === undefined ? Boolean(cur.is_active) : !(b.is_active === false || b.is_active === 0 || b.is_active === '0');
  if (b.is_active !== undefined && nextActive !== Boolean(cur.is_active)) {
    const permissions = await permissionsForUser(req.user);
    if (!hasPermission(permissions, 'users.deactivate')) throw bad('You do not have permission to change user status', 403);
  }
  const requestedPrimary = str(b.role, 40).toLowerCase();
  const primaryRole = normalizedRequested.includes('admin') ? 'admin' :
    (normalizedRequested.includes(requestedPrimary) ? requestedPrimary :
      (normalizedRequested.includes(cur.role) ? cur.role : normalizedRequested[0]));
  const email = b.email === undefined ? cur.email : str(b.email, 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('A valid email is required');
  if (b.password) checkPassword(b.password);
  const passwordHash = b.password ? await bcrypt.hash(b.password, 12) : null;
  const conn = await pool.getConnection();
  let updated;
  try {
    await conn.beginTransaction();
    const {roles, organizationId} = await resolveRoleOrg(
      req,
      normalizedRequested,
      b.organization_id !== undefined ? b.organization_id : cur.organization_id,
      conn
    );
    if (isSelf && organizationId !== cur.organization_id) throw bad('You cannot change your own organization', 409);
    const [activeAdmins] = await conn.query(
      `SELECT u.id FROM app_users u
       JOIN app_user_roles ur ON ur.user_id = u.id
       JOIN app_roles r ON r.id = ur.role_id
       WHERE r.name = 'admin' AND r.is_active = 1 AND u.is_active = 1 FOR UPDATE`
    );
    const removesActiveAdmin = Boolean(cur.is_active) && cur.roles.includes('admin') && (!nextActive || !roles.includes('admin'));
    if (removesActiveAdmin && activeAdmins.length <= 1) {
      throw bad('Assign another active Super Administrator before changing this account', 409);
    }
    const fields = ['role = ?', 'organization_id = ?', 'email = ?'];
    const params = [primaryRole, organizationId, email];
    if (b.display_name !== undefined) { fields.push('display_name = ?'); params.push(str(b.display_name, 160) || null); }
    if (b.username !== undefined) { fields.push('username = ?'); params.push(str(b.username, 80).toLowerCase()); }
    if (b.is_active !== undefined) { fields.push('is_active = ?'); params.push(nextActive ? 1 : 0); }
    if (passwordHash) { fields.push('password_hash = ?'); params.push(passwordHash); }
    await conn.query(`UPDATE app_users SET ${fields.join(', ')} WHERE id = ?`, [...params, cur.id]);
    if (assignmentsChanged) {
      await conn.query('DELETE FROM app_user_roles WHERE user_id = ?', [cur.id]);
      await conn.query(
        'INSERT INTO app_user_roles (user_id,role_id,assigned_by) SELECT ?,id,? FROM app_roles WHERE name IN (?)',
        [cur.id, req.user.id, roles]
      );
    }
    const [rows] = await conn.query(`SELECT ${USER_COLS} FROM app_users WHERE id = ?`, [cur.id]);
    updated = {...rows[0], roles};
    await appendActivity(conn, {
      organizationId,
      entityType: 'users',
      entityId: cur.id,
      action: 'update',
      changes: {before: cur, after: updated, ...(assignmentsChanged ? {assignedRoles: {before: cur.roles, after: roles}} : {})},
      user: req.user,
    });
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.json({data: updated});
} catch (e) { next(e); } });
router.delete('/users/:id', requireRole('admin'), async (req, res, next) => { try {
  const cur = await loadManageable(req, req.params.id);
  if (String(cur.id) === String(req.user.id)) throw bad('You cannot delete your own account', 409);
  await pool.query('DELETE FROM app_users WHERE id = ?', [cur.id]);
  await audit(req, 'users', cur.id, 'delete', {before: cur}, cur.organization_id);
  res.json({success: true});
} catch (e) { next(e); } });

export default router;
