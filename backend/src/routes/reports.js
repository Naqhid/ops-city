import {Router} from 'express';
import {pool} from '../db.js';
import {isPlatformAdmin} from '../middleware/auth.js';
import {hasPermission,permissionsForUser} from '../permissions.js';

const router=Router();
const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const reportSql={
  'available-units':`SELECT u.UnitID,u.UnitCode,u.UnitName,b.BuildingID,b.BuildingName,f.FloorName,b.Organization_OrganizationID OrganizationID
    FROM Unit u JOIN Floor f ON f.FloorID=u.Floor_FloorID JOIN Building b ON b.BuildingID=f.Building_BuildingID
    WHERE NOT EXISTS (SELECT 1 FROM Tenant t WHERE t.UnitID=u.UnitID AND LOWER(COALESCE(t.Status,'')) NOT IN ('inactive','vacated','terminated','closed'))`,
  occupancy:`SELECT t.TenantID,t.Name TenantName,t.Status TenantStatus,t.Type TenantType,t.ExpiryDate IDExpiry,
    b.BuildingName,b.BuildingID,f.FloorName,u.UnitName,u.UnitCode,t.OrganizationID
    FROM Tenant t LEFT JOIN Building b ON b.BuildingID=t.BuildingID LEFT JOIN Floor f ON f.FloorID=t.FloorID LEFT JOIN Unit u ON u.UnitID=t.UnitID`,
  'tenant-rent':`SELECT s.ScheduleID,s.DueDate,s.ChargeType,s.ExpectedAmount,s.PaidAmount,s.Balance,s.Currency,s.Status,
    t.TenantID,t.Name TenantName,b.BuildingID,b.BuildingName,u.UnitName,s.OrganizationID
    FROM LeaseSchedule s JOIN PropertyLease l ON l.LeaseID=s.LeaseID AND l.EntityType='tenant'
    LEFT JOIN Tenant t ON t.TenantID=l.TenantID LEFT JOIN Building b ON b.BuildingID=l.BuildingID LEFT JOIN Unit u ON u.UnitID=l.UnitID`,
  'owner-rent':`SELECT s.ScheduleID,s.DueDate,s.ChargeType,s.ExpectedAmount,s.PaidAmount,s.Balance,s.Currency,s.Status,
    l.BuildingID,b.BuildingName,l.OwnerID,b.OwnerName,l.StartDate,l.EndDate,s.OrganizationID
    FROM LeaseSchedule s JOIN PropertyLease l ON l.LeaseID=s.LeaseID AND l.EntityType='building'
    LEFT JOIN Building b ON b.BuildingID=l.BuildingID`,
  expenses:`SELECT e.ExpenseID,e.ExpenseDate,e.ExpenseType,e.Description,e.Amount,e.PaidAmount,e.Balance,e.Currency,e.Status,
    e.BuildingID,b.BuildingName,e.UnitID,u.UnitName,e.OrganizationID
    FROM PropertyExpense e LEFT JOIN Building b ON b.BuildingID=e.BuildingID LEFT JOIN Unit u ON u.UnitID=e.UnitID`,
  renewals:`SELECT LeaseID,EntityType,BuildingID,TenantID,Version,Status,StartDate,EndDate,NoticeDate,RenewalDate,MonthlyRent,Currency,OrganizationID
    FROM PropertyLease WHERE Status IN ('Active','Closing')`,
  'building-cost':`SELECT c.*,b.BuildingName,b.BuildingID,b.Organization_OrganizationID OrganizationID
    FROM Costing c LEFT JOIN Building b ON b.BuildingID=c.BuildingID`,
  'subscription-renewals':`SELECT OrganizationID,OrgCode,Name,City,Country,Phone,Email,Currency,Status,SubscStatus,SubscRenewDate,EndDateSubsc,SubAmount
    FROM Organization`,
};

router.get('/:reportType',async(req,res,next)=>{try{
  const permissions=await permissionsForUser(req.user);
  if(!hasPermission(permissions,'reports.view')) throw bad('You do not have permission to view reports',403);
  const sql=reportSql[req.params.reportType];
  if(!sql) throw bad('Unknown report type',404);
  const params=[];
  const where=[];
  const scopedOrg=req.query.organizationId && isPlatformAdmin(req.user)?Number(req.query.organizationId):req.user.organizationId;
  const organizationColumns={
    'available-units':'b.Organization_OrganizationID',occupancy:'t.OrganizationID',
    'tenant-rent':'s.OrganizationID','owner-rent':'s.OrganizationID',expenses:'e.OrganizationID',
    renewals:'OrganizationID','building-cost':'c.OrganizationID','subscription-renewals':'OrganizationID',
  };
  const organizationColumn=organizationColumns[req.params.reportType];
  if(organizationColumn&&scopedOrg){where.push(`${organizationColumn} = ?`);params.push(scopedOrg)}
  if(req.query.startDate||req.query.endDate){
    const column=req.params.reportType==='expenses'?'e.ExpenseDate':req.params.reportType.includes('rent')?'s.DueDate':
      req.params.reportType==='renewals'?'EndDate':req.params.reportType==='subscription-renewals'?'SubscRenewDate':
      req.params.reportType==='occupancy'?'t.ExpiryDate':null;
    if(!column) throw bad('Date filters are not available for this report');
    if(req.query.startDate){const date=String(req.query.startDate);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw bad('startDate must be YYYY-MM-DD');where.push(`${column} >= ?`);params.push(date)}
    if(req.query.endDate){const date=String(req.query.endDate);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw bad('endDate must be YYYY-MM-DD');where.push(`${column} <= ?`);params.push(date)}
  }
  if(req.query.buildingId&&['expenses','tenant-rent','owner-rent','available-units','occupancy'].includes(req.params.reportType)){
    const column=req.params.reportType==='available-units'?'b.BuildingID':req.params.reportType==='occupancy'?'t.BuildingID':
      req.params.reportType==='expenses'?'e.BuildingID':'l.BuildingID';
    where.push(`${column} = ?`);params.push(req.query.buildingId)
  }
  const finalSql=where.length?`${sql}${sql.includes(' WHERE ')?' AND ':' WHERE '}${where.join(' AND ')}`:sql;
  const [rows]=await pool.query(`${finalSql} LIMIT 5000`,params);
  res.json({data:rows});
}catch(e){next(e)}});
export default router;
