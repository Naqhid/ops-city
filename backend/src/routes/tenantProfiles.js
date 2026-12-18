import {Router} from 'express';
import {pool} from '../db.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, hasPermission, permissionsForUser, requirePermission} from '../permissions.js';

// Tenant identity/contact fields stored in TenantProfileDetails (migration 021).
// Every query is scoped to the caller's organization.
const router = Router();
router.use(requireOrganization);
const bad = (message, status = 400) => Object.assign(new Error(message), {status});
const FIELDS = {Nationality: 80, Gender: 20, MaritalStatus: 20, CompanyContact: 100, UtilitiesResponsibility: 40, MaintenanceResponsibility: 40};

async function loadTenant(req, tenantId) {
  const admin = isPlatformAdmin(req.user);
  const [rows] = await pool.query(`SELECT TenantID,OrganizationID FROM Tenant WHERE TenantID = ?${admin ? '' : ' AND OrganizationID = ?'} LIMIT 1`, admin ? [tenantId] : [tenantId, req.user.organizationId]);
  if (!rows.length) throw bad('Tenant not found', 404);
  return rows[0];
}

router.get('/tenant-profile-details', requirePermission('tenants.view'), async (req, res, next) => { try {
  const admin = isPlatformAdmin(req.user);
  const [rows] = await pool.query(`SELECT d.* FROM TenantProfileDetails d JOIN Tenant t ON t.TenantID = d.TenantID${admin ? '' : ' WHERE t.OrganizationID = ?'}`, admin ? [] : [req.user.organizationId]);
  res.json({data: rows});
} catch (e) { next(e); } });

const canSaveProfile = async (req, res, next) => { try { const p = await permissionsForUser(req.user); if (hasPermission(p, 'tenants.edit') || hasPermission(p, 'tenants.create')) return next(); res.status(403).json({error: 'You do not have permission to perform this action'}); } catch (e) { next(e); } };

router.put('/tenants/:id/profile-details', canSaveProfile, requireWriteAccess, async (req, res, next) => { try {
  const tenant = await loadTenant(req, req.params.id);
  const body = req.body || {};
  const fields = {};
  for (const [column, max] of Object.entries(FIELDS)) fields[column] = String(body[column] ?? '').trim().slice(0, max) || null;
  const dob = body.DateOfBirth ? String(body.DateOfBirth).slice(0, 10) : null;
  if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(new Date(`${dob}T00:00:00Z`).getTime()))) throw bad('Date of birth must be a valid date');
  fields.DateOfBirth = dob;
  const columns = Object.keys(fields);
  const [beforeRows] = await pool.query('SELECT * FROM TenantProfileDetails WHERE TenantID = ?', [tenant.TenantID]);
  await pool.query(`INSERT INTO TenantProfileDetails (TenantID,OrganizationID,${columns.join(',')},UpdatedBy)
    VALUES (?,?,${columns.map(() => '?').join(',')},?) ON DUPLICATE KEY UPDATE ${columns.map(c => `${c}=VALUES(${c})`).join(',')},UpdatedBy=VALUES(UpdatedBy)`,
    [tenant.TenantID, tenant.OrganizationID, ...columns.map(c => fields[c]), req.user.email]);
  const [afterRows] = await pool.query('SELECT * FROM TenantProfileDetails WHERE TenantID = ?', [tenant.TenantID]);
  await appendActivity(pool, {organizationId: tenant.OrganizationID, entityType: 'tenant-history', entityId: tenant.TenantID, action: 'profile_details_updated', changes: {before: beforeRows[0] || null, after: afterRows[0]}, user: req.user});
  res.json({data: afterRows[0]});
} catch (e) { next(e); } });

export default router;
