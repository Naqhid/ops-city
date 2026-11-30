# React Feature Checklist - Manual Acceptance Test Guide

This guide verifies the features in `docs/react-feature-checklist.md`. It is intended for browser testing against a backed-up MySQL database. Do not test destructive or financial workflows in production until the database and application have been approved.

## 1. Test prerequisites

### 1.1 Database and application

1. Back up the MySQL database before testing.
2. Confirm the existing database is the source of truth.
3. Configure `backend/.env`.
4. Configure the frontend `.env` with `VITE_API_URL=http://localhost:4000/api`.
5. Start the backend: `cd backend && npm run dev`.
6. Start the frontend: `npm install && npm run dev`.
7. Open `http://localhost:4000/api/health`.
8. Confirm the response reports `"status":"ok"` and `"database":"connected"`.
9. Open the frontend and sign in.

Run migrations before testing:

```powershell
cd backend
npm run migrate
```

Do not re-import `Avion.sql`, a database ZIP, or a database backup over the test database.

### 1.2 Required test data

Create or select at least:

- Two organizations
- One Super Administrator
- One organization administrator
- One manager
- One viewer
- Two or more buildings
- One building with active units
- One building with inactive and reserved units
- One tenant with an active lease
- One tenant with an expired or soon-expiring ID
- One owner
- Bank account records
- Agreement templates
- Invoice email configuration
- One user with no organizational assignment

### 1.3 Browser test roles

Use separate browser profiles or sign out between accounts.

| Account | Expected access |
| --- | --- |
| Super Administrator | Can switch organizations and see all organizations |
| Organization Administrator | Can manage permitted organization records |
| Manager | Can create and edit permitted records |
| Viewer | Can view permitted data but cannot create or update |
| Unassigned/non-org user | No organization data or organization-scoped operations |

Record each test case, tester, date, browser, account, expected result, actual result, evidence, and status.

## 2. General UI and safety tests

For every list page, verify:

- Loading state appears while data is being fetched.
- Empty state appears for no matches or no records.
- Search and clear behavior works.
- Refresh reloads the backend data.
- Sorting and pagination work.
- CSV or export controls export only filtered rows.
- API and permission errors are displayed clearly.
- No form shows stale or unrelated organization data.

For every create/edit form, verify:

- Required fields are marked.
- Save is disabled or rejected while required data is missing.
- Save is disabled while a request is in progress.
- Invalid dates and negative amounts are rejected.
- Success and error messages are visible.
- Closing an unsaved building or tenant form warns before discarding changes.
- Destructive actions display a confirmation containing the record name and consequences.

## 3. Roles and access

### 3.1 Roles list

Verify:

- Role name, assigned-user count, permission count, update date, and update actor are shown.
- Search by role name or identifier works.
- Create, view, edit, duplicate, archive/restore, and delete actions appear according to permission.
- An archived role cannot be assigned to a new user.
- A role assigned to users cannot be permanently deleted.
- Duplicate role creates a new draft name with copied permissions.

### 3.2 Role form

Create a role with at least one permission.

Verify:

- Role name is required and unique.
- Description is optional.
- Select All and Clear All work by permission group.
- Saving with no permissions is rejected.
- Saving is retained after reopening the role.
- Removing a permission warns about impact on active users.

### 3.3 User-to-role assignment

Create or edit a user and:

- Verify name, email, organization, status, and roles are shown.
- Assign multiple active roles and save.
- Verify assignments appear immediately and in activity history.
- Deactivate a user and confirm sign-in is blocked.
- Reactivate the user and confirm sign-in is restored.
- Attempt to remove the final active Super Administrator role.
- Confirm the application blocks the change unless another active Super Administrator exists.
- Confirm users cannot change their own organization or deactivate themselves.

### 3.4 Access behavior

Sign in with Viewer and confirm:

- Restricted navigation is hidden.
- Direct navigation to a restricted route shows the permission-denied page.
- Restricted API calls return `403`.
- A read-only role cannot create or update records.

Switch to a second organization and verify:

- Search results are organization-scoped.
- Exported data is organization-scoped.
- Direct IDs, documents, notifications, and shared URLs do not expose another organization.

## 4. Organizations

### 4.1 Organization list

Verify search and filters for:

- Organization code
- Name
- Address
- City
- Country
- Phone
- Email
- Status
- Currency
- Subscription status
- Renewal date range

Verify CSV export contains the current filtered rows only.

### 4.2 Create organization

Create an organization and verify required fields:

- Name
- Address line 1
- City
- Country
- Currency
- Phone
- Valid email

Verify optional fields:

- Address line 2
- Postal/PIN code
- Website
- Primary and secondary contacts
- Subscription details
- Comments

Test invalid values:

- Invalid email
- Invalid website
- Negative subscription amount
- Invalid start/end date order
- Missing required address fields

Verify save creates an activity/history entry and returns to the list or profile.

### 4.3 Organization profile

Open an organization profile and test:

- Overview information
- Building list
- Create building shortcut
- User list
- Organization documents
- Activity and history
- Document preview and download
- Document archive
- Field-change history

Archive the organization and verify:

- New buildings and tenant/lease activity are blocked.
- Existing records remain readable.
- Restore permits new activity.

Permanent deletion is only allowed for an organization with no dependent records. Verify the application reports dependent records instead of deleting silently.

## 5. Buildings

### 5.1 Building directory

Verify search and filters for:

- Building code, number, name, address
- Zone, street
- Owner
- Organization
- Building type
- Category
- Ownership type
- Status
- City/country
- Availability
- Lease expiry

Verify status values:

- Active
- Inactive
- Decommissioned
- Returned to Owner
- Under Renovation
- Archived

Test view, edit, manage floors/units, manage tenants, owner lease/rents, expenses, documents, history, archive/restore, permanent delete, refresh, and CSV export.

### 5.2 Create/edit building

Create a building and verify:

- Organization selection is restricted for ordinary users.
- Building code/name validation works.
- Building type is required.
- Address and location fields save correctly.
- Latitude is between -90 and 90.
- Longitude is between -180 and 180.
- The Open Map action works with valid coordinates.
- Total area and constructed area reject negative values.
- Building value rejects negative values.
- Leased or managed buildings require an owner.
- Owner can be created without losing form data.
- Unit of measurement is retained.

Test Save:

- Saves the building.
- Keeps the building open or returns according to the selected action.
- Saves and opens floor/unit actions where available.
- Logs every changed field and actor.
- Confirms unsaved changes before cancel.

### 5.3 Building profile

Verify the Overview tab shows:

- Identity
- Location
- Ownership
- Utilities
- Valuation
- Occupancy
- Owner lease dates
- Open maintenance expense count/balance
- Map preview where coordinates exist

Test profile shortcuts:

- Edit
- Add floor
- Add unit
- Add tenant
- Create expense
- Owner lease/rents
- Upload document

## 6. Floors and units

### 6.1 Floor

Add a floor and verify:

- Floor name is required.
- Floor name is unique within the building.
- Area, constructed area, common area, and description save.
- An occupied floor cannot be deleted.
- An empty floor can be deleted.
- Deleting a floor with vacant units requires confirmation.

### 6.2 Unit

Add units and verify:

- Unit name/code is required.
- Unit name is unique within the building.
- Building and floor are preselected and valid.
- Bedroom, bathroom, hall, kitchen, and balcony counts save.
- Furnishing and meter fields save.
- Area and comments save.
- Status supports Available, Occupied, Reserved, Under Maintenance, Inactive, and Archived.
- An active tenant can only be allocated to an Available unit.
- A unit occupied or reserved by another tenant cannot be reallocated.
- Occupied units show tenant information.
- Available units show Add Tenant.
- A unit with an active tenant cannot be permanently deleted.
- A unit with lease/rent history requires a clear permanent-delete confirmation.
- Archive is used instead of permanent deletion for financial or lease history.

## 7. Owner leases and building rents

### 7.1 Lease setup

Create or edit an owner lease and verify:

- Owner is required.
- Start date precedes end date.
- Currency is valid.
- Monthly rent and deposit are non-negative.
- Notice period and renewal date are sensible.
- Notice date cannot be after the lease end date.
- Renewal date falls within the lease period.
- Save creates a versioned lease.
- A lease with posted payments cannot be silently edited.

### 7.2 Rent schedules

Create a monthly schedule and verify:

- A preview shows the line count and total.
- Only the confirmed schedule is created.
- Monthly lines cover the selected period.
- Due date, charge type, expected amount, paid amount, balance, status, currency, and invoice status are shown.

Test one-time charges and:

- Deposit line types
- Editing unpaid lines
- Blocking silent editing of paid lines
- Adjustments/debits/credits with a reason
- Payment method, bank, reference, date, and comments
- Partial payment changes status to Partially Paid
- Full payment changes status to Paid
- Overpayment is rejected

Test file attachment, preview, download, and removal according to permissions.

### 7.3 Invoice and agreement

Generate an invoice or receipt:

- Select schedule rows.
- Verify organization, recipient, building context, line items, totals, currency, reference, and document number.
- Preview, print, and download PDF.
- Email with a valid address.
- Verify sent date and status.
- Void as an authorized user.
- Confirm the original remains visible and the void reason is retained.

Generate a building agreement:

- Select an agreement template.
- Verify placeholder replacement.
- Verify PDF generation.
- Download, print, and email the agreement.
- Reopening it shows the original template and lease version.

### 7.4 Renew and close out

Renew the owner lease and verify:

- The old version remains visible.
- A new version is created.
- No overlapping active contracts are allowed.
- Only renewal schedules are generated.
- Old schedules and documents remain linked to the old version.

Close out the building lease and verify:

- Closure date and comments are required.
- Final charges/refunds can be entered.
- Unpaid rows block final close-out.
- Approved or waived settlements are recorded.
- Completing close-out marks the lease closed and building Returned to Owner.
- Canceling close-out leaves the lease active and preserves audit history.

## 8. Tenants

### 8.1 Tenant directory

Verify filters and columns:

- Tenant name and ID
- Organization
- Building/floor/unit
- Phone/email
- Tenant status
- Lease status
- Lease end date
- Outstanding balance
- Nationality
- Occupancy
- Payment status
- Upcoming renewal
- Expired ID

Verify create, view, edit, record payment, invoice/receipt, renew, close out, documents, history, archive, and export actions.

### 8.2 Tenant stepper

Test all six steps.

Step 1 - Allocation:

- Organization, building, floor, and unit cascade correctly.
- Unit is Available.
- Unit availability is rechecked at save.
- Inactive, Reserved, Under Maintenance, or Archived units are rejected.
- Save Draft preserves incomplete information.
- Cancel warns when changes are unsaved.

Step 2 - Identity:

- Tenant name is required.
- ID type and ID number are required.
- Expiry date is required for ID types that use expiry.
- Duplicate ID is warned or rejected according to policy.
- Nationality and email are required.
- Invalid email is rejected.

Step 3 - Rental/contract:

- Contract start precedes end.
- Rental and lease status are valid.
- Monthly rent is non-negative.
- Currency is valid.
- Security deposit is non-negative.
- Responsibility fields are retained.

Step 4 - Previous landlord:

- Previous duration and dates are retained.
- Notice and renewal dates are valid.

Step 5 - Referee, settlement, broker:

- Referee, settlement, and broker fields save.
- Negative settlement values are rejected unless the field intentionally represents a credit.

Step 6 - Documents:

- Multiple files can be queued.
- File size and type restrictions are enforced.
- Files upload after tenant completion.
- A failed upload leaves data recoverable.

Test Save Tenant, Save and Create Schedule, Save and Generate Agreement, and Back/Next.

### 8.3 Tenant profile

Verify Overview alerts for:

- ID expiry
- Rent overdue
- Contract expiry
- Notice due
- Missing documents

Verify identity, allocation, contract, rent, deposit, responsibilities, and outstanding balance.

### 8.4 Rent schedule and payment

Test:

- Monthly schedule preview and generation
- One-time charge
- Security and maintenance deposits
- Defect charge types
- Edit unpaid lines
- Reject editing posted/paid lines
- Record partial and full payments
- Reject payment above the outstanding balance
- Add debit/credit adjustment with reason
- Delete unpaid line
- Preserve paid lines
- Waive a line with permission and reason
- Upload/view/download/remove attachments
- Generate invoice/receipt
- Email invoice/receipt

### 8.5 Lease versions and renewals

Verify newest-first order:

- Sequence/version
- Start/end date
- Status
- Monthly rent
- Deposits
- Notice date
- Created by/date

Open an old version and confirm it does not replace the current lease.

Renew and verify:

- Dates and rent can change.
- The previous version remains unchanged.
- A new version is saved.
- New schedule generation only affects the renewal.
- No overlapping active contracts exist for the unit.

### 8.6 Tenant close-out

Verify:

- Closure date and reason are required.
- Deposits, unpaid rent, defect deductions, and refunds calculate clearly.
- Authorised adjustments require a reason.
- Pending close-out transactions are created.
- Final payment/refund can be recorded.
- Close-out cannot complete with unsettled rows.
- Completing close-out marks tenant inactive.
- Completing close-out ends occupancy and sets unit Available.
- Cancel close-out preserves all draft or generated records.

### 8.7 Tenant agreements

Test available templates and placeholders:

- Organization name
- Tenant name
- Contract term
- Start/end date
- Current date
- Monthly rent
- Security and maintenance deposits
- Payment schedule

Verify:

- Preview before generation
- PDF is generated and stored
- View/download/print/email work
- Regeneration uses the selected template and preserves the old agreement
- Source template/version and lease version are retained

### 8.8 Tenant documents

For each document, verify:

- Upload
- Preview
- Download
- Replace with a new version
- Edit metadata
- Archive/delete
- Identity/contract/supporting/attachment/close-out categories
- Search by type, upload date, expiry date, and lease version

### 8.9 Tenant history

Verify a chronological timeline contains:

- Profile changes
- Unit changes
- Lease versions
- Schedule generation
- Payments
- Invoices
- Reminders
- Close-out actions
- Document changes

Confirm View Details shows old/new values and linked records.

## 9. Expenses and maintenance

Create building, floor, unit, maintenance, electricity, water, and general expense records.

Verify:

- Building is preselected where applicable.
- Floor/unit is optional or correctly restricted.
- Expense type and description are required.
- Year/month and expense date are retained.
- Amount and currency are valid.
- Non-negative amounts are enforced.
- Attachment types include invoice, quotation, photo, proof, and other.

Test edit:

- Unpaid/unposted expense can be edited.
- Paid/posted expense is blocked from silent editing.
- Adjustment is recorded separately with reason.

Test payment:

- Payment date, method, bank/account, debit/credit item, reference, and comments save.
- Partial payment updates balance and status.
- Full payment updates status to Paid.
- Overpayment is rejected.

Test:

- Attach/upload/view/download/remove
- Print invoice/receipt
- Email invoice/receipt
- Delete/archive unpaid/unposted expense with confirmation
- Paid expense cannot be deleted

## 10. Building, tenant, and organization documents

Verify for every document area:

- Allowed file types are enforced.
- Maximum file size is enforced.
- Uploading an empty file is rejected.
- Preview works for supported types.
- Downloaded file name and content are correct.
- Replace keeps the old version.
- Metadata changes are auditable.
- Archive does not silently destroy history.
- Other organizations cannot download or preview direct URLs.
- Staff-only visibility is enforced.

## 11. Invoices and receipts

Test tenant rent, owner rent, and building expense sources.

Verify invoice/receipt contains:

- Organization identity
- Recipient
- Building/unit/tenant context
- Line items
- Subtotal and total
- Currency
- Payment information
- References
- Document number

Test:

- Preview
- Print
- Download PDF
- Email
- Void
- View history

After void:

- Original is still visible.
- Status is Voided.
- Reason and actor are retained.
- Voided documents cannot be emailed.

## 12. Notifications and reminders

Generate reminders and verify in-app and email cases for:

- Tenant ID expiry
- Contract expiry
- Lease notice date
- Renewal date
- Due/overdue rent
- Incomplete close-out
- Subscription expiry
- Owner lease renewal

For each reminder:

- View record navigates to the correct entity.
- Mark read changes status.
- Snooze uses a valid date and changes status.
- Dismiss requires a reason for critical reminders.
- Email requires a valid address.
- Other organizations cannot read or change the reminder.

Test missing configuration:

- Email failure is reported clearly.
- Reminder data is retained.

## 13. Reports and exports

For every report:

- Available units/buildings
- Active/inactive tenant occupancy
- Tenant rent due/paid/partially paid/overdue/outstanding
- Owner rent due/paid/outstanding
- Building maintenance/expense by building/unit/type/date
- Lease and tenant renewals due
- Building cost and valuation
- Organization subscription renewals

Verify:

- Organization scope is correct.
- Super Administrator organization filter works.
- Ordinary users cannot select another organization.
- Search and date filters work.
- Building filter works for relevant reports.
- Table view and sorting work.
- CSV export works.
- Print/PDF behavior works where provided.
- Zero-result and loading states are clear.
- Exported rows match the filtered table.

## 14. Shared financial and validation rules

Verify globally:

- Money is shown with a currency.
- App-wide date format is consistent.
- Currency values are not negative unless they are authorized refunds/credits.
- Payments cannot exceed outstanding balances unless overpayment credits are explicitly designed.
- Paid/posted records cannot be silently edited or deleted.
- Reversal/credit/adjustment leaves audit history.
- Organizations, buildings, floors, and units do not duplicate codes/names where prohibited.
- Tenant is not assigned to occupied, reserved, inactive, or archived units.
- Contract start date is before end date.
- Active contracts do not overlap for the same unit.
- Permanent delete blocks financial, lease, tenant, or document history.
- Every destructive action names the record and outcome.

## 15. Security and organization isolation

Test with two organizations and two browser sessions:

1. Sign in to Organization A.
2. Capture record URLs and IDs.
3. Sign in to Organization B.
4. Open Organization A URLs directly.
5. Try Organization A API IDs directly.
6. Try Organization A document download/preview URLs.
7. Try Organization A exports and report URLs.
8. Try Organization A reminder and notification IDs.

Expected result: each request is rejected or filtered, and no Organization A data is returned.

Also verify:

- Expired tokens are rejected.
- Inactive users are rejected.
- Deactivated users cannot sign in.
- Read-only users cannot mutate data.
- Super Administrator-only organization switching is enforced.
- HTML and JavaScript file uploads are rejected.
- SQL/ID parameter tampering does not expose records.

## 16. Database and migration checks

Before testing:

- Create a named MySQL backup.
- Record the migration count and migration names.
- Confirm `migration_history` includes migrations 001 through 015.
- Confirm all schema objects used by the application exist.

After testing:

- Verify no test rows are accidentally left in production.
- Archive or remove test records according to policy.
- Keep financial and audit test records if they are needed for evidence.
- Restore the database backup if testing created unwanted production changes.

## 17. Browser and responsive checks

Test with:

- Desktop Chrome
- Desktop Edge
- Mobile viewport
- Tablet viewport

Verify:

- Sidebar navigation opens and closes.
- Tables are readable and horizontally scrollable.
- Modals fit the viewport.
- Forms can be completed on mobile.
- PDF and document actions work.
- Unsaved-change warnings remain usable.
- No horizontal page overflow exists outside tables.

## 18. Test result template

Copy this table into a test-execution document:

| ID | Area | Test case | Account/organization | Steps | Expected | Actual | Evidence | Status | Tested by | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-001 | Roles | Search role | Organization admin | Search unique role name | Matching role only |  | Screenshot | Pass/Fail |  |  |
| O-001 | Organizations | Archive organization | Organization admin | Archive with reason | New activity blocked |  | Screenshot | Pass/Fail |  |  |
| B-001 | Buildings | Add occupied unit | Manager | Add active tenant to unit | Allocation blocked |  | Screenshot | Pass/Fail |  |  |
| T-001 | Tenants | Reassign unit | Manager | Allocate occupied unit | Allocation rejected |  | Screenshot | Pass/Fail |  |  |
| I-001 | Invoices | Void invoice | Authorized admin | Void with reason | Voided, not deleted |  | PDF/screenshot | Pass/Fail |  |  |
| S-001 | Security | Cross-org direct URL | Organization B | Open organization A ID | 403 or no data |  | Screenshot/API result | Pass/Fail |  |  |

## 19. Acceptance criteria

The checklist is accepted only when:

- All critical and high-risk test cases pass.
- No data crosses organization boundaries.
- No paid or posted financial record can be silently changed or deleted.
- Every close-out, renewal, payment, invoice, and document action preserves history.
- All destructive actions require confirmation.
- PDF, print, download, export, and email outputs are correct.
- Loading, empty, error, success, and no-permission states are clear.
- Migration and backup procedures are documented and verified.
- Any failed test is assigned an owner and tracked to closure.
