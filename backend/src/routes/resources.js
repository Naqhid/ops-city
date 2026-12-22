import {Router} from 'express';
import {pool} from '../db.js';
import {resources, references} from '../resources.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, hasPermission, permissionsForUser} from '../permissions.js';
const router = Router();
const ident = s => '`' + String(s).replace(/`/g, '``') + '`';
async function schema(table) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM ${ident(table)}`);
  return {cols: new Set(rows.map(r => r.Field)), primary: rows.find(r => r.Key === 'PRI')?.Field};
}
const bodyOf = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});
// Platform admins are unscoped. Everyone else is limited to their own organization.
const orgScope = (req, orgCol) => isPlatformAdmin(req.user) ? {sql: '', params: []} : {sql: ` AND ${ident(orgCol)} = ?`, params: [req.user.organizationId]};

router.use(requireOrganization);

// Rejects writes that point a BuildingID/TenantID/UnitID/FloorID at another organization's row.
async function checkReferences(req, data) {
  if (isPlatformAdmin(req.user)) return;
  for (const [field, resource] of Object.entries(references)) {
    const value = data[field];
    if (value === undefined || value === null || value === '') continue;
    const [table, pk, orgCol] = resources[resource];
    const [rows] = await pool.query(`SELECT 1 FROM ${ident(table)} WHERE ${ident(pk)} = ? AND ${ident(orgCol)} = ? LIMIT 1`, [value, req.user.organizationId]);
    if (!rows.length) { const err = new Error(`${field} does not belong to your organization`); err.status = 400; throw err; }
  }
}

router.get('/', async (req, res) => res.json({resources: Object.keys(resources)}));

const conflict = msg => Object.assign(new Error(msg), {status: 409});
const INACTIVE_TENANT = ['Inactive', 'Vacated', 'Terminated', 'Closed'];
// Number of units on the floor and how many have a tenant. Returns null when the floor is not visible to the caller.
async function floorUsage(req, floorId) {
  const scope = orgScope(req, 'OrganizationID');
  const [f] = await pool.query(`SELECT FloorID FROM Floor WHERE FloorID = ?${scope.sql} LIMIT 1`, [floorId, ...scope.params]);
  if (!f.length) return null;
  const [u] = await pool.query('SELECT COUNT(*) n FROM Unit WHERE Floor_FloorID = ?', [floorId]);
  const [t] = await pool.query(`SELECT COUNT(*) n FROM Tenant WHERE (FloorID = ? OR UnitID IN (SELECT UnitID FROM Unit WHERE Floor_FloorID = ?)) AND Status NOT IN (${INACTIVE_TENANT.map(() => '?').join(',')})`, [floorId, floorId, ...INACTIVE_TENANT]);
  return {units: u[0].n, occupied: t[0].n > 0};
}
router.get('/floors/:id/delete-check', async (req, res, next) => { try {
  const usage = await floorUsage(req, req.params.id);
  if (!usage) return res.status(404).json({error: 'Record not found'});
  res.json({data: usage});
} catch (e) { next(e); } });

router.get('/activity', async (req, res, next) => { try {
  const admin = isPlatformAdmin(req.user);
  const entityType = String(req.query.entityType || '');
  if (!entityType) return res.status(400).json({error: 'entityType is required'});
  const tenantHistory = entityType === 'tenant-history';
  const buildingHistory = entityType === 'building-history';
  const activityArea = tenantHistory ? 'tenants' : buildingHistory ? 'buildings' : permissionAreaForEntity(entityType);
  const permissions = await permissionsForUser(req.user);
  if (!admin && (!activityArea || !hasPermission(permissions, `${activityArea}.history`))) {
    return res.status(403).json({error: 'You do not have permission to view this history'});
  }
  if (tenantHistory && !req.query.entityId) return res.status(400).json({error: 'entityId is required for tenant history'});
  if (buildingHistory && !req.query.entityId) return res.status(400).json({error: 'entityId is required for building history'});
  const orgClause = admin ? '' : ' WHERE OrganizationID = ?';
  const params = admin ? [] : [req.user.organizationId];
  let where;
  // Related record IDs are collected with separate queries and matched as plain values. This avoids
  // collation clashes between ActivityLog.EntityID and CAST(... AS CHAR), and a missing optional
  // table (e.g. PropertyExpense before its migration) only drops that part of the history.
  const idsOf = async (sql, args) => {
    try { const [r] = await pool.query(sql, args); return r.map(x => String(x.id)); }
    catch (e) { if (e.code === 'ER_NO_SUCH_TABLE' || e.code === 'ER_BAD_FIELD_ERROR') return []; throw e; }
  };
  const related = async groups => {
    const parts = [], args = [];
    for (const [type, ids] of groups) {
      if (!ids.length) continue;
      parts.push(`(EntityType = ? AND EntityID IN (${ids.map(() => '?').join(',')}))`);
      args.push(type, ...ids);
    }
    return {sql: parts.join(' OR '), args};
  };
  if (tenantHistory || buildingHistory) {
    const id = String(req.query.entityId).slice(0, 100);
    const groups = tenantHistory ? [
      ['tenants', [id]],
      ['tenant-leases', await idsOf('SELECT LeaseID id FROM PropertyLease WHERE TenantID = ?', [id])],
      ['tenant-lease-schedule', await idsOf('SELECT s.ScheduleID id FROM LeaseSchedule s JOIN PropertyLease l ON l.LeaseID = s.LeaseID WHERE l.TenantID = ?', [id])],
    ] : [
      ['buildings', [id]],
      ['floors', await idsOf('SELECT FloorID id FROM Floor WHERE Building_BuildingID = ?', [id])],
      ['units', await idsOf('SELECT u.UnitID id FROM Unit u JOIN Floor f ON f.FloorID = u.Floor_FloorID WHERE f.Building_BuildingID = ?', [id])],
      ['building-leases', await idsOf('SELECT LeaseID id FROM PropertyLease WHERE BuildingID = ?', [id])],
      ['building-lease-schedule', await idsOf('SELECT s.ScheduleID id FROM LeaseSchedule s JOIN PropertyLease l ON l.LeaseID = s.LeaseID WHERE l.BuildingID = ?', [id])],
      ['expenses', await idsOf('SELECT ExpenseID id FROM PropertyExpense WHERE BuildingID = ?', [id])],
    ];
    const r = await related(groups);
    where = `${orgClause ? ' WHERE OrganizationID = ? AND ' : ' WHERE '}(${r.sql})`;
    params.push(...r.args);
  } else {
    const conditions = ['EntityType = ?'];
    params.push(entityType.slice(0, 80));
    if (req.query.entityId) { conditions.push('EntityID = ?'); params.push(String(req.query.entityId).slice(0, 100)); }
    where = `${orgClause ? ' WHERE OrganizationID = ? AND ' : ' WHERE '}${conditions.join(' AND ')}`;
  }
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const [rows] = await pool.query(
    `SELECT ActivityID,OrganizationID,EntityType,EntityID,Action,Changes,ActorID,ActorEmail,CreatedAt
     FROM ActivityLog${where} ORDER BY ActivityID DESC LIMIT ?`,
    [...params, limit]
  );
  res.json({data: rows});
} catch (e) { next(e); } });

function permissionAreaForEntity(entityType) {
  const areas = {
    organizations: 'organizations', users: 'users', roles: 'roles', buildings: 'buildings',
    floors: 'floors_units', units: 'floors_units', 'building-leases': 'building_leases',
    'tenant-leases': 'tenant_leases', tenants: 'tenants', expenses: 'expenses',
    'building-lease-schedule': 'building_leases', 'tenant-lease-schedule': 'tenant_leases',
  };
  return areas[entityType] || null;
}

const permissionArea = {
  buildings: 'buildings', floors: 'floors_units', units: 'floors_units',
  'unit-rents': 'building_leases', tenants: 'tenants', rentals: 'tenant_leases',
  costs: 'expenses', agreements: 'agreements', owners: 'buildings',
  'investor-relations': 'finance', 'building-portfolios': 'buildings',
  'unit-pricing': 'building_leases', sources: 'finance', banks: 'finance',
  investments: 'finance', investors: 'finance',
};
router.use('/:resource', async (req, res, next) => {
  try {
    const area = permissionArea[req.params.resource];
    if (!area) return next();
    let action = req.method === 'GET' ? 'view' :
      req.method === 'POST' ? 'create' : req.method === 'PUT' ? 'edit' :
      req.method === 'DELETE' ? 'delete' : null;
    if (action === 'delete' && req.params.resource === 'tenants') action = 'archive';
    if (action === 'delete' && req.params.resource === 'unit-rents') action = 'edit';
    if (!action) return next();
    const permissions = await permissionsForUser(req.user);
    if (!hasPermission(permissions, `${area}.${action}`)) {
      return res.status(403).json({error: 'You do not have permission to perform this action'});
    }
    next();
  } catch (e) { next(e); }
});

// Business rules that apply on top of generic CRUD.
async function validateWrite(req, name, data, id) {
  if (name === 'buildings') {
    let current = {};
    if (id) {
      const [rows] = await pool.query('SELECT BuildingName,BlCode,Organization_OrganizationID FROM Building WHERE BuildingID = ?' + (isPlatformAdmin(req.user) ? '' : ' AND Organization_OrganizationID = ?'), isPlatformAdmin(req.user) ? [id] : [id, req.user.organizationId]);
      current = rows[0] || {};
    }
    const buildingName = String(data.BuildingName ?? current.BuildingName ?? '').trim();
    const buildingCode = String(data.BlCode ?? current.BlCode ?? '').trim();
    const organizationId = data.Organization_OrganizationID ?? current.Organization_OrganizationID ?? req.user.organizationId;
    if (!buildingName) throw Object.assign(new Error('Building name is required'), {status: 400});
    if (!buildingCode) throw Object.assign(new Error('Building code is required'), {status: 400});
    if (!organizationId) throw Object.assign(new Error('Select an organization for this building'), {status: 400});
    const scopeSql = ' AND Organization_OrganizationID = ?';
    if (data.BlCode !== undefined || id) {
      const params = [buildingCode, id || 0, organizationId];
      const [duplicates] = await pool.query(`SELECT BuildingID FROM Building WHERE BlCode = ? AND BuildingID <> ?${scopeSql} LIMIT 1`, params);
      if (duplicates.length) throw Object.assign(new Error('Building code must be unique within the organization'), {status: 409});
    }
    const [duplicateNames] = await pool.query(`SELECT BuildingID FROM Building WHERE LOWER(TRIM(BuildingName)) = LOWER(?) AND BuildingID <> ?${scopeSql} LIMIT 1`, [buildingName, id || 0, organizationId]);
    if (duplicateNames.length) throw Object.assign(new Error('Building name must be unique within the organization'), {status: 409});
    return;
  }
  if (name === 'floors') {
    let buildingId = data.Building_BuildingID;
    if (id && buildingId === undefined) {
      const [current] = await pool.query('SELECT Building_BuildingID FROM Floor WHERE FloorID = ?', [id]);
      buildingId = current[0]?.Building_BuildingID;
    }
    if (!buildingId || !String(data.FloorName ?? '').trim()) throw Object.assign(new Error('Floor name and building are required'), {status: 400});
    const buildingScope = isPlatformAdmin(req.user) ? '' : ' AND Organization_OrganizationID = ?';
    const [parent] = await pool.query(`SELECT BuildingID FROM Building WHERE BuildingID = ?${buildingScope} LIMIT 1`, [buildingId, ...(isPlatformAdmin(req.user) ? [] : [req.user.organizationId])]);
    if (!parent.length) throw Object.assign(new Error('Floor building does not belong to your organization'), {status: 403});
    const [duplicates] = await pool.query('SELECT FloorID FROM Floor WHERE Building_BuildingID = ? AND LOWER(FloorName) = LOWER(?) AND FloorID <> ? LIMIT 1', [buildingId, String(data.FloorName).trim(), id || 0]);
    if (duplicates.length) throw Object.assign(new Error('Floor name must be unique within the building'), {status: 409});
    return;
  }
  if (name === 'units') {
    let floorId = data.Floor_FloorID;
    let unitName = data.UnitName;
    if (id && (floorId === undefined || unitName === undefined)) {
      const [current] = await pool.query('SELECT Floor_FloorID,UnitName FROM Unit WHERE UnitID = ?', [id]);
      floorId = floorId ?? current[0]?.Floor_FloorID;
      unitName = unitName ?? current[0]?.UnitName;
    }
    if (!floorId || !String(unitName ?? '').trim()) throw Object.assign(new Error('Unit name and floor are required'), {status: 400});
    const scopeSql = isPlatformAdmin(req.user) ? '' : ' AND f.OrganizationID = ? AND b.Organization_OrganizationID = ?';
    const scopeParams = isPlatformAdmin(req.user) ? [] : [req.user.organizationId, req.user.organizationId];
    const [parent] = await pool.query(`SELECT f.FloorID FROM Floor f JOIN Building b ON b.BuildingID=f.Building_BuildingID WHERE f.FloorID = ?${scopeSql} LIMIT 1`, [floorId, ...scopeParams]);
    if (!parent.length) throw Object.assign(new Error('Unit floor does not belong to your organization'), {status: 403});
    if (data.ProfileUnitStatus !== undefined && !['Available', 'Occupied', 'Reserved', 'Under Maintenance', 'Inactive', 'Archived'].includes(String(data.ProfileUnitStatus))) throw Object.assign(new Error('Unit occupancy status is invalid'), {status: 400});
    const [duplicates] = await pool.query(`SELECT u.UnitID FROM Unit u JOIN Floor f ON f.FloorID=u.Floor_FloorID WHERE f.Building_BuildingID=(SELECT Building_BuildingID FROM Floor WHERE FloorID=?) AND LOWER(u.UnitName)=LOWER(?) AND u.UnitID<>? LIMIT 1`, [floorId, String(unitName).trim(), id || 0]);
    if (duplicates.length) throw Object.assign(new Error('Unit name must be unique within the building'), {status: 409});
    return;
  }
  if (name === 'tenants') {
    let values = data;
    let currentTenant = null;
    if (id) {
      const tenantScope = orgScope(req, 'OrganizationID');
      const [current] = await pool.query(
        `SELECT BuildingID,FloorID,UnitID,Status FROM Tenant WHERE TenantID = ?${tenantScope.sql} LIMIT 1`,
        [id, ...tenantScope.params]
      );
      if (!current.length) return;
      currentTenant = current[0];
      values = {...current[0], ...data};
    }
    if (!values.BuildingID || !values.FloorID || !values.UnitID) {
      throw Object.assign(new Error('Building, floor, and unit are required for tenant allocation'), {status: 400});
    }
    const orgClause = isPlatformAdmin(req.user)
      ? ''
      : ' AND u.OrganizationID = ? AND f.OrganizationID = ? AND b.Organization_OrganizationID = ?';
    const orgParams = isPlatformAdmin(req.user) ? [] : [req.user.organizationId, req.user.organizationId, req.user.organizationId];
    const [allocation] = await pool.query(
      `SELECT 1 FROM Unit u
       JOIN Floor f ON f.FloorID = u.Floor_FloorID
       JOIN Building b ON b.BuildingID = f.Building_BuildingID
       WHERE u.UnitID = ? AND f.FloorID = ? AND b.BuildingID = ?
         ${orgClause}
       LIMIT 1`,
      [values.UnitID, values.FloorID, values.BuildingID, ...orgParams]
    );
    if (!allocation.length) throw Object.assign(new Error('The selected unit and floor do not belong to this building'), {status: 400});
    const activeStatus = String(values.Status ?? 'Active').toLowerCase();
    if (!['inactive', 'vacated', 'terminated', 'closed'].includes(activeStatus)) {
      const unitSchema = await schema('Unit');
      if (unitSchema.cols.has('ProfileUnitStatus') && (!id || Number(values.UnitID) !== Number(currentTenant?.UnitID))) {
        const unitScope = orgScope(req, 'OrganizationID');
        const [unitStatus] = await pool.query(`SELECT ProfileUnitStatus FROM Unit WHERE UnitID = ?${unitScope.sql} LIMIT 1`, [values.UnitID, ...unitScope.params]);
        if (!unitStatus.length || unitStatus[0].ProfileUnitStatus !== 'Available') throw conflict('A tenant can only be allocated to a unit marked Available');
      }
      const [occupied] = await pool.query(
        `SELECT TenantID FROM Tenant WHERE UnitID = ? AND Status NOT IN ('Inactive','InActive','Vacated','Terminated','Closed')
         AND TenantID <> ? LIMIT 1`,
        [values.UnitID, id || 0]
      );
      if (occupied.length) throw conflict('This unit is already occupied by an active tenant');
    }
    return;
  }
  if (name !== 'unit-rents') return;
  let status = data.Status, unitId = data.UnitID;
  if (id && (status === undefined || unitId === undefined)) {
    const [cur] = await pool.query('SELECT Status, UnitID FROM UnitRent WHERE RentID = ?', [id]);
    status = status ?? cur[0]?.Status; unitId = unitId ?? cur[0]?.UnitID;
  }
  if (!['Active', 'Inactive'].includes(status)) throw Object.assign(new Error('Status must be Active or Inactive'), {status: 400});
  if (status === 'Active') {
    const [dup] = await pool.query('SELECT 1 FROM UnitRent WHERE UnitID = ? AND Status = \'Active\' AND RentID <> ? LIMIT 1', [unitId, id || 0]);
    if (dup.length) throw conflict('This unit already has an Active rent. Set the other rent to Inactive first.');
  }
}
async function beforeDelete(req, name, id, conn) {
  if (name === 'tenants') {
    const scope = orgScope(req, 'OrganizationID');
    const [own] = await conn.query(`SELECT Status FROM Tenant WHERE TenantID = ?${scope.sql} LIMIT 1`, [id, ...scope.params]);
    if (!own.length) return;
    if (!INACTIVE_TENANT.includes(String(own[0].Status))) {
      throw conflict('Archive or close out an active tenant instead of deleting it');
    }
    const [history] = await conn.query(
      `SELECT COUNT(*) n FROM (
         SELECT RentalID id FROM TenantRental WHERE TenantID = ?
         UNION ALL SELECT LeaseID id FROM PropertyLease WHERE TenantID = ?
       ) history`,
      [id, id]
    );
    if (Number(history[0].n) > 0) throw conflict('Tenant cannot be permanently deleted because lease or payment history exists');
  }
  if (name === 'buildings') {
    const scope = orgScope(req, 'Organization_OrganizationID');
    const [own] = await conn.query(`SELECT 1 FROM Building WHERE BuildingID = ?${scope.sql} LIMIT 1`, [id, ...scope.params]);
    if (!own.length) return;
    const [history] = await conn.query(
      `SELECT COUNT(*) n FROM (
         SELECT FloorID id FROM Floor WHERE Building_BuildingID = ?
         UNION ALL SELECT LeaseID id FROM PropertyLease WHERE BuildingID = ?
         UNION ALL SELECT ExpenseID id FROM PropertyExpense WHERE BuildingID = ?
         UNION ALL SELECT FileID id FROM BuildingFile WHERE BuildingID = ?
       ) history`,
      [id, id, id, id]
    );
    if (Number(history[0].n) > 0) throw conflict('Archive the building instead of deleting it; dependent floors, leases, expenses or documents exist');
  }
  if (name === 'floors') {
    const usage = await floorUsage(req, id);
    if (!usage) return;
    if (usage.occupied) throw conflict('Floor cannot be deleted because tenants are occupied in the floor units');
    await conn.query('DELETE FROM UnitRent WHERE UnitID IN (SELECT UnitID FROM Unit WHERE Floor_FloorID = ?)', [id]);
    await conn.query('DELETE FROM Unit WHERE Floor_FloorID = ?', [id]);
  }
  if (name === 'units') {
    const scope = orgScope(req, 'OrganizationID');
    const [own] = await pool.query(`SELECT 1 FROM Unit WHERE UnitID = ?${scope.sql} LIMIT 1`, [id, ...scope.params]);
    if (!own.length) return; // the delete below answers 404
    const [t] = await pool.query(`SELECT COUNT(*) n FROM Tenant WHERE UnitID = ? AND Status NOT IN (${INACTIVE_TENANT.map(() => '?').join(',')})`, [id, ...INACTIVE_TENANT]);
    if (t[0].n) throw conflict('Unit cannot be deleted because a tenant is occupying it');
    await conn.query('DELETE FROM UnitRent WHERE UnitID = ?', [id]);
  }
}

router.get('/:resource', async (req, res, next) => { try {
  const cfg = resources[req.params.resource]; if (!cfg) return res.status(404).json({error: 'Unknown resource'});
  const [table, pk, orgCol] = cfg, {cols} = await schema(table);
  const where = [], params = [];
  const scope = orgScope(req, orgCol); if (scope.sql) { where.push(`${ident(orgCol)} = ?`); params.push(...scope.params); }
  if (req.query.q) { const searchable = [...cols].filter(c => !['Data', 'PasswordHash'].includes(c)).slice(0, 30); if (searchable.length) { where.push('(' + searchable.map(c => `${ident(c)} LIKE ?`).join(' OR ') + ')'); params.push(...searchable.map(() => `%${String(req.query.q).slice(0, 100)}%`)); } }
  for (const [key, val] of Object.entries(req.query)) { if (['q', 'page', 'limit', 'sort', 'order'].includes(key) || !cols.has(key)) continue; where.push(`${ident(key)} = ?`); params.push(val); }
  const page = Math.max(1, Number.parseInt(req.query.page) || 1), limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit) || 25));
  const sort = cols.has(req.query.sort) ? req.query.sort : pk, order = String(req.query.order).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const [countRows] = await pool.query(`SELECT COUNT(*) total FROM ${ident(table)}${w}`, params);
  const [rows] = await pool.query(`SELECT * FROM ${ident(table)}${w} ORDER BY ${ident(sort)} ${order} LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  res.json({data: rows, pagination: {page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit)}});
} catch (e) { next(e); } });

router.get('/:resource/:id', async (req, res, next) => { try {
  const cfg = resources[req.params.resource]; if (!cfg) return res.status(404).json({error: 'Unknown resource'});
  const [table, pk, orgCol] = cfg, scope = orgScope(req, orgCol);
  const [rows] = await pool.query(`SELECT * FROM ${ident(table)} WHERE ${ident(pk)} = ?${scope.sql} LIMIT 1`, [req.params.id, ...scope.params]);
  if (!rows.length) return res.status(404).json({error: 'Record not found'});
  res.json({data: rows[0]});
} catch (e) { next(e); } });

router.post('/:resource', requireWriteAccess, async (req, res, next) => { try {
  const cfg = resources[req.params.resource]; if (!cfg) return res.status(404).json({error: 'Unknown resource'});
  const [table, pk, orgCol] = cfg, {cols} = await schema(table), data = {...bodyOf(req)};
  if (!isPlatformAdmin(req.user)) data[orgCol] = req.user.organizationId; // never trust a client-supplied organization
  // Legacy Building amenity flags are NOT NULL without a default; unchecked/hidden amenities are stored as 0.
  if (req.params.resource === 'buildings') for (const col of ['IndoorGym','OutdoorGym','SwimmingPool','PrivateParking','GuestParking','ParkCourtYard','KidsPlayArea','JoggingTrack','TennisCourt','BasketballCourt','FreeWifi','Elevators','ConferenceRoom','IndependentSuperMarket']) if (cols.has(col) && data[col] == null) data[col] = 0;
  await checkReferences(req, data);
  await validateWrite(req, req.params.resource, data, null);
  const fields = Object.keys(data).filter(k => cols.has(k) && k !== pk);
  if (!fields.length) return res.status(400).json({error: 'No valid fields supplied. Use the exact column names from the database schema.'});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(`INSERT INTO ${ident(table)} (${fields.map(ident).join(',')}) VALUES (${fields.map(() => '?').join(',')})`, fields.map(k => data[k] === undefined ? '' : data[k]));
    const [rows] = await conn.query(`SELECT * FROM ${ident(table)} WHERE ${ident(pk)} = ? LIMIT 1`, [result.insertId]);
    const created = rows[0] || {[pk]: result.insertId, ...data};
    await appendActivity(conn, {organizationId: created[orgCol], entityType: req.params.resource, entityId: result.insertId, action: 'create', changes: {after: created}, user: req.user});
    await conn.commit();
    res.status(201).json({data: created});
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
} catch (e) { next(e); } });

router.put('/:resource/:id', requireWriteAccess, async (req, res, next) => { try {
  const cfg = resources[req.params.resource]; if (!cfg) return res.status(404).json({error: 'Unknown resource'});
  const [table, pk, orgCol] = cfg, {cols} = await schema(table), data = {...bodyOf(req)}, scope = orgScope(req, orgCol);
  if (!isPlatformAdmin(req.user)) delete data[orgCol]; // records cannot be moved between organizations
  await checkReferences(req, data);
  await validateWrite(req, req.params.resource, data, req.params.id);
  const fields = Object.keys(data).filter(k => cols.has(k) && k !== pk);
  if (!fields.length) return res.status(400).json({error: 'No valid fields supplied'});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [beforeRows] = await conn.query(`SELECT * FROM ${ident(table)} WHERE ${ident(pk)} = ?${scope.sql} LIMIT 1`, [req.params.id, ...scope.params]);
    if (!beforeRows.length) { await conn.rollback(); return res.status(404).json({error: 'Record not found'}); }
    const [result] = await conn.query(`UPDATE ${ident(table)} SET ${fields.map(k => ident(k) + ' = ?').join(',')} WHERE ${ident(pk)} = ?${scope.sql}`, [...fields.map(k => data[k]), req.params.id, ...scope.params]);
    const [rows] = await conn.query(`SELECT * FROM ${ident(table)} WHERE ${ident(pk)} = ?${scope.sql} LIMIT 1`, [req.params.id, ...scope.params]);
    const updated = rows[0];
    await appendActivity(conn, {organizationId: updated[orgCol], entityType: req.params.resource, entityId: req.params.id, action: 'update', changes: {before: beforeRows[0], after: updated}, user: req.user});
    await conn.commit();
    res.json({data: updated, changed: result.affectedRows > 0});
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
} catch (e) { next(e); } });

router.delete('/:resource/:id', requireWriteAccess, async (req, res, next) => { try {
  const cfg = resources[req.params.resource]; if (!cfg) return res.status(404).json({error: 'Unknown resource'});
  const [table, pk, orgCol] = cfg, scope = orgScope(req, orgCol);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(`SELECT * FROM ${ident(table)} WHERE ${ident(pk)} = ?${scope.sql} LIMIT 1`, [req.params.id, ...scope.params]);
    if (!rows.length) { await conn.rollback(); return res.status(404).json({error: 'Record not found'}); }
    await beforeDelete(req, req.params.resource, req.params.id, conn);
    const [result] = await conn.query(`DELETE FROM ${ident(table)} WHERE ${ident(pk)} = ?${scope.sql}`, [req.params.id, ...scope.params]);
    if (!result.affectedRows) { await conn.rollback(); return res.status(404).json({error: 'Record not found'}); }
    await appendActivity(conn, {organizationId: rows[0][orgCol], entityType: req.params.resource, entityId: req.params.id, action: 'delete', changes: {before: rows[0]}, user: req.user});
    await conn.commit();
    res.json({success: true});
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
} catch (e) { next(e); } });
export default router;
