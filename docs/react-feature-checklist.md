# React Application Feature Checklist

This document is a functional specification for rebuilding the Roles, Organizationt, Building Management, and Tenant Maintenance portions of the legacy application in React/TSX. It describes what a user sees and does; it deliberately does not prescribe API, database, or component implementation details.

## Product rules used everywhere

- Every list supports loading, empty, error, and no-permission states.
- Every list has search, filters, sortable columns, pagination, and a refresh button.
- Every create, update, payment, renewal, close-out, archive, and delete action shows a success or error message.
- Use **Archive/Deactivate** as the normal removal action. Only allow **Delete permanently** to authorised administrators after a confirmation that states the consequences.
- Show the organization name in the header and scope ordinary users to that organization. Only Super Administrators can switch organizations or see all data.
- All changes to organizations, buildings, leases, tenants, schedules, payments, and documents must appear in an activity/history log: what changed, old and new value, who changed it, and when.
- Dates must use one application-wide format and timezone. Money always shows its currency.
- Required fields are marked clearly. Save buttons remain disabled while a form is invalid or saving.
- Closing a form with unsaved changes asks the user whether to discard changes.

---

# 1. Roles and Access

## 1.1 Roles list page

### What the user sees

- Page title: **Manage Roles**.
- Search box: search by role name or role identifier.
- **Search**, **Clear**, **Refresh**, and **Create role** buttons.
- Table columns: role name, number of assigned users, number of permissions, last updated date, last updated by, and Actions.
- Actions on every row:
  - **View** — opens a read-only role drawer/page.
  - **Edit** — opens the role form with existing values.
  - **Duplicate** — creates a draft copy with the same permissions and a new name.
  - **Archive/Restore** — removes/restores role availability without losing history.
  - **Delete permanently** — shown only when no users are assigned, or after users have been reassigned.

### Create/edit role form

Fields:

- Role name — required, unique; examples: Property Manager, Accountant, Tenant Officer.
- Description — optional plain-language explanation of the job role.
- Role status — Active or Archived.
- Permissions — grouped checkbox list with **Select all**, **Clear all**, and per-section selection.

Permission groups to provide:

| Area | Permissions to offer |
| --- | --- |
| Dashboard | View dashboard |
| Organizations | View, create, edit, archive, delete, view history |
| Users | View, invite/create, edit, activate/deactivate, reset password, assign roles |
| Roles | View, create, edit, archive, delete |
| Buildings | View, create, edit, archive, delete, upload documents, view history |
| Floors and units | View, create, edit, archive/delete |
| Building leases and rents | View, create/edit schedules, post payment, issue invoice, renew, close out |
| Building expenses/maintenance | View, create/edit, post payment, issue invoice, delete |
| Tenants | View, create, edit, archive/close out, upload documents, view history |
| Tenant leases and rents | View, create/edit schedules, post payment, issue invoice, renew, close out |
| Agreements | View templates, edit templates, generate, download, email |
| Reports | View and export each report |
| Finance | View financial transactions and post approved transactions |

Buttons and outcomes:

- **Save role** — validates the name and at least one permission; saves the role and returns to the role list with a success message.
- **Cancel** — returns to the list; warns if there are unsaved changes.
- **View assigned users** — opens a filtered user list for this role.
- **Remove permission** — removes only after Save is clicked; show a warning if it will take access away from active users.

## 1.2 User-to-role assignment

- A user profile must display name, email, organization, status, and assigned roles.
- **Assign role** opens a multi-select list of active roles.
- **Save assignments** applies the selection immediately and records it in the audit trail.
- **Deactivate user** blocks sign-in but retains their records and history.
- A Super Administrator cannot accidentally remove the final active Super Administrator role without assigning another one first.

## 1.3 Access behaviour

- A user without access sees a clear “You do not have permission” page, not a broken or blank page.
- Hidden navigation is not sufficient: the page/action itself must reject access.
- All ordinary users see only their own organization’s data. Search, export, documents, direct links, and notifications must obey that rule.

---

# 2. Organization Management

## 2.1 Organization list page

### Filters and columns

- Search by organization code, name, address, city, country, phone, email, or status.
- Filters: Active/Inactive/Archived, country, city, currency, subscription status, and renewal date range.
- Columns: organization code, organization name, address, city/country, main phone, email, currency, status, subscription end date, and Actions.

### Buttons and outcomes

- **Create organization** — opens a blank organization form.
- **View** — opens organization profile with tabs described below.
- **Edit** — opens the organization form.
- **Buildings** — opens the building list pre-filtered to this organization.
- **History** — opens the change/version history.
- **Archive/Restore** — prevents/allows new activity without losing records.
- **Delete permanently** — only allowed for an empty organization, otherwise show which dependent records must be moved or archived.
- **Export** — downloads the currently filtered list.

## 2.2 Organization create/edit form

### Basic information section

- Organization code — generated automatically; editable only by authorised administrators.
- Organization name — required.
- Address line 1 — required.
- Address line 2 — optional.
- Postal/PIN code — optional.
- City — required.
- Country — required dropdown.
- Default currency — required dropdown.
- Main phone — required.
- Main email — required, valid email format.
- Website — required in the legacy system; make it optional if the organization has no website, while validating a supplied web address.
- Status — Active, Inactive, or Archived.
- Internal comments — optional.

### Contacts section

- Primary contact name.
- Primary contact email.
- Primary contact phone.
- Secondary contact name.
- Secondary contact email.
- Secondary contact phone.
- Add/remove additional contacts if more than two are needed.

### Subscription section

- Subscription duration/number of years.
- Subscription amount.
- Payment frequency: Monthly, Quarterly, Half-yearly, Yearly, or custom.
- Subscription start date.
- Subscription end date.
- Subscription renewal date.
- Subscription status: Active, Due soon, Expired, Cancelled.

### Form buttons

- **Save organization** — creates or updates the organization, creates a history entry, and returns to the profile/list.
- **Save and add building** — saves then opens the new-building form with this organization selected.
- **Cancel** — discards/asks about unsaved changes.
- **Deactivate/Archive** — asks for a reason and prevents new buildings, leases, and tenant records unless restored.

## 2.3 Organization profile

Tabs:

- **Overview** — contact, address, currency, status, subscription summary, and summary counts.
- **Buildings** — all organization buildings with a **Create building** button.
- **Users** — organization users and their statuses/roles, if the viewer has permission.
- **Documents** — organization-level documents, upload/download/preview/remove.
- **Activity & history** — every version and change, with a **View version** action.

---

# 3. Building Management

## 3.1 Building directory

### Filters

- Text search: building code, building number, name, address, zone, street, owner, meter number, organization, or category.
- Organization, owner, building type, category, ownership type, status, city/country, availability, and lease-expiry filters.
- Status values: Active, Inactive, Decommissioned, Returned to Owner, Under Renovation, and Archived.

### Columns

- Building code, building name, organization, owner, type/category, address, number of floors, status, occupancy/available-unit count, lease end/renewal date, and Actions.

### Buttons

- **Create building** — starts a building wizard/form.
- **View** — opens building profile.
- **Edit** — opens building form.
- **Manage floors/units** — opens the profile’s Floors & Units tab.
- **Manage tenants** — opens tenant list filtered to this building.
- **Owner lease/rents** — opens building lease and rent workspace.
- **Expenses & maintenance** — opens building expense workspace.
- **Documents** — opens document tab.
- **History** — shows field-change history.
- **Archive/Restore** and, where allowed, **Delete permanently**.
- **Export** — downloads the filtered directory.

## 3.2 Building create/edit form

### Organization and identity

- Organization — required dropdown; Super Administrators may choose any active organization, ordinary users only their own.
- Building code — generated unique code.
- Building name — required.
- Building number.
- Building type — required; configure values such as Residential, Commercial, Mixed Use, Villa, Apartment, Office, Warehouse, Land.
- Category/name/classification.
- Status — Active, Inactive, Decommissioned, Returned to Owner, Under Renovation.
- Number of floors.

### Address and location

- Building number.
- Zone number.
- Street number.
- Address line 1 and address line 2.
- City.
- Country.
- Latitude and longitude, with **Pick on map** and **Open map** buttons.

### Area and construction

- Construction zone.
- Construction block.
- Construction site.
- Total land/plot area.
- Constructed area.
- Unit of measurement (for example sq ft or sq m).

### Ownership and utilities

- Ownership type — Owned, Leased, Managed, or other configured value.
- Owner — required for owner-managed/leased buildings; provide **Add owner** without losing form data.
- Electricity/water responsibility — building owner, tenant, organization, or shared.
- Paid by — person/party responsible for utility payment.
- Electricity number/meter/account number.
- Water number/meter/account number.
- Internal notes/comments.

### Valuation and owner lease

- Current building value.
- Value currency.
- Valuation as-of date.
- Owner lease start date and end date.
- Lease duration in years, months, and days.
- Notice period amount and type: Days, Months, Years.
- Calculated notice date and renewal date; users can override only with a reason.
- Owner lease rent amount, currency, rent start date, rent end date, advance amount, payment method, and reference.

### Form buttons

- **Save building** — validates required fields, unique code/name rules, non-negative areas, and valid dates.
- **Save and add floors** — saves then takes the user to Floors & Units.
- **Save and add documents** — saves then opens Documents.
- **Cancel** — returns safely.

## 3.3 Building profile

Show a header with building name/code, organization, status, address, owner, occupancy summary, and primary actions: **Edit**, **Add floor**, **Add unit**, **Add tenant**, **Create expense**, **Owner lease/rents**, **Upload document**.

Tabs:

### Overview

- All building identity, location, ownership, utility, valuation, and lease fields.
- Map preview if coordinates exist.
- Key reminders: owner lease expiry, notice/renewal date, unpaid owner rent, open maintenance costs.

### Floors and units

Floor fields:

- Floor code/name — required.
- Floor area.
- Constructed area.
- Common area.
- Description/comments.

Floor buttons:

- **Add floor**, **Edit**, **View**, **Archive/Delete**.
- **Add unit** on a floor — creates a unit already linked to that floor.

Unit fields:

- Unit code/name — required and unique within the building.
- Building and floor — preselected/read-only when created from a floor.
- Bedroom count, bathroom count, hall count, kitchen count, balcony count.
- Furnishing details.
- Electricity number and water number.
- Unit rent.
- Unit area, status, and comments.
- Occupancy: Available, Occupied, Reserved, Under Maintenance, Inactive.

Unit buttons:

- **Add unit**, **Edit unit**, **View unit**, **Archive/Delete unit**.
- **Add tenant** — only enabled for an available unit; launches tenant form with building/floor/unit selected.
- **View tenant** — shown for an occupied unit.

Rules:

- Do not let an active tenant be assigned to an occupied/reserved/archived unit.
- Do not delete a floor/unit with active tenants; offer archive or transfer workflow.

### Owner lease and building rents

This is the money the organization pays or owes to the building owner/landlord.

Lease fields:

- Owner, lease status, contract term, start/end date, notice period/type/date, renewal date, currency, payment method, reference, and description.

Schedule/deposit line fields:

- Charge type: Monthly Rent, Security Deposit, Electricity & Water Deposit, Maintenance Deposit, Miscellaneous, Other, and configured defect/deduction types.
- Description.
- Amount and currency.
- Schedule date; for monthly rent, start and end date.
- Payment method.
- Year and month.
- Reference.

Schedule table columns:

- Due date, charge type, description, expected amount, paid amount, balance, currency, payment status, payment date, payment method, reference, attachments, invoice/receipt status, and Actions.

Buttons and outcomes:

- **Generate monthly schedule** — creates monthly rent rows between the selected start/end dates; previews count and total before saving.
- **Add one-time charge/deposit** — adds a single schedule row.
- **Edit schedule row** — can alter unpaid lines; paid lines require an adjustment/reversal workflow.
- **Record payment** — opens payment modal: paid amount, payment date, method, bank/account, debit/credit item, reference, and comments; marks fully paid rows Paid and partly paid rows Partially Paid.
- **Add difference/adjustment** — records an additional debit/credit row with reason rather than silently changing the original amount.
- **Attach file** — uploads proof/document to the schedule row.
- **Generate invoice/receipt** — produces a printable/downloadable receipt for selected rows and marks them invoiced.
- **Email invoice/receipt** — previews recipient and message, then records sent date/status.
- **Renew lease** — starts a new lease version, retaining old lease, deposits, schedules, and documents.
- **Close out/return to owner** — opens close-out form described below.

Building lease close-out fields:

- Closure date.
- Closure comments.
- Refunds/deposits/deductions by type.
- Payment method, currency, reference, and supporting documents.

Close-out behaviour:

- Show unpaid rows and block final close-out until they are settled, waived with approval, or transferred.
- Create explicit final-charge/refund records.
- Mark the building Returned to Owner only after confirmation; retain full history.

### Expenses and maintenance

This tab tracks money spent on the building, a floor, or a unit.

Expense types:

- General building expense.
- Maintenance expense.
- Electricity expense.
- Water expense.
- Other configurable types.

Expense fields:

- Building — preselected.
- Optional floor and unit.
- Expense type and description.
- Year, month, due/expense date.
- Amount, paid amount, and remaining balance.
- Currency.
- Payment method.
- Bank/account details.
- Debit/credit item/category.
- Reference.
- Payment date.
- Comments.
- Attachment(s): invoice, quotation, photo, proof of payment, and other documents.

Expense table buttons:

- **Create expense** — opens expense form.
- **Edit** — edits unpaid/unposted expense; posted expenses require adjustment/reversal.
- **Record payment** — records payment details and updates balance/status.
- **Add adjustment** — creates a separate difference line.
- **View attachments**, **Upload attachment**, **Download attachment**, **Remove attachment**.
- **Print invoice/receipt** and **Email invoice/receipt**.
- **Delete/Archive** — only allowed for unpaid/unposted expense, with confirmation.

### Documents

Document fields:

- Document type, title, file, description, effective date, expiry date, related lease/expense (optional), and visibility level.

Buttons:

- **Upload document**, **Preview**, **Download**, **Replace version**, **Edit metadata**, **Archive/Delete**.

### Activity & history

- Filter by date, user, action, and category (profile, floor, unit, lease, payment, expense, document).
- **View version** shows previous values.
- **Restore version** creates a new change based on the prior version; it does not erase history.

---

# 4. Tenant Maintenance

## 4.1 Tenant list

### Filters and columns

- Search by tenant name, ID/registration number, email, phone, building, floor, unit, organization, status, tenant type, and lease end date.
- Filters: organization, building, floor, unit, tenant status, tenant type, nationality, lease status, occupancy, payment status, upcoming renewal, and expired ID.
- Columns: tenant name, tenant ID, organization, building, floor, unit, phone/email, tenant status, lease status, lease end date, outstanding balance, and Actions.

### Buttons

- **Create tenant** — opens tenant form.
- **View** — opens tenant profile.
- **Edit** — opens tenant form.
- **Record payment** — opens payment form for due rental rows.
- **Create invoice/receipt** — selects unpaid/paid rows as appropriate.
- **Renew lease** — starts a new lease version.
- **Close out** — starts tenant close-out flow.
- **Documents** — opens tenant document tab.
- **History** — opens tenant/lease timeline.
- **Archive** — for inactive historical tenants; never destroy payment/lease history.
- **Export** — downloads filtered tenants.

## 4.2 Tenant create/edit form

Use stepper sections so staff do not miss information. The selected organization, building, floor, and unit must cascade: selecting one reloads the valid choices below it.

### Step 1: Allocation

- Organization — required.
- Building — required; limited to selected organization.
- Floor — required; limited to selected building.
- Unit — required; limited to selected floor and only Available units.
- Tenant status — Active or Inactive; default Active.
- Tenant type — Personal or Organization.

Buttons:

- **Next** validates allocation and confirms that the unit is still available.
- **Save draft** saves incomplete data without activating tenancy.
- **Cancel** returns safely.

### Step 2: Tenant identity and contact

- Tenant name — required.
- ID type — Identification ID, Driving License, Passport, Commercial Registration No., or configured type.
- ID/registration number — required; warn on a possible duplicate.
- ID expiry date — required where the selected ID has an expiry date.
- Nationality/country — required.
- Contact phone.
- Contact email — required and valid.
- Address line 1/address line 2.
- Nature of work: Employed, Self Employed, Business, Other.
- Employer/company name.
- Company contact.
- General comments.

### Step 3: Tenant rental/contract details

- Is rental active? Yes/No.
- Is lease active? Yes/No, if your business needs both concepts.
- Contract status: Active/Inactive.
- Contract duration: years, months, days.
- Contract start date — required.
- Contract end date — required; must be after start date.
- Notice period number.
- Notice period type: Days, Months, Years.
- Calculated notice date.
- Renewal date.
- Monthly rent amount.
- Currency.
- Payment method: Bank Transfer, Cash, Online, Credit Card, Debit Card, Cheque, Cash Deposit, or configured method.
- Rent reference.
- Security deposit amount.
- Security deposit currency.
- Security deposit method: Cash Deposit, Cheque, Amanah/Trust Deposit, or configured method.
- Security deposit reference.
- Electricity/water responsibility.
- Maintenance responsibility.

### Step 4: Previous landlord/lease details (if used)

- Previous/landlord lease duration.
- Start date/end date.
- Notice period/date and renewal date.
- Currency, lease amount, payment method, reference.

### Step 5: Referee, settlement, broker

Reference/referee fields:

- Name, address, ID, phone, company, email, comments.

Settlement fields:

- Settlement amount, date, payment method, reference, comments.

Broker fields:

- Broker name, ID, fee/cost, payment method, payment date, reference.

### Step 6: Documents

- Identity document type.
- Supporting-document type.
- Document title.
- File upload (multiple files).
- Document list with name, type, title, upload date, expiry date, and actions.

Document buttons:

- **Upload**, **Preview**, **Download**, **Edit details**, **Remove**.

### Tenant form completion buttons

- **Save tenant** — validates all required data, confirms the unit is still free, creates/updates tenant, logs a version, and opens the tenant profile.
- **Save and create schedule** — saves the tenant then opens schedule generation with contract values prefilled.
- **Save and generate agreement** — saves the tenant then opens agreement preview/generation.
- **Back/Next** — move through steps without losing entered fields.

## 4.3 Tenant profile

Header: tenant name, current status, building/floor/unit, organization, contract end date, outstanding balance, and buttons **Edit**, **Record payment**, **Create invoice**, **Renew**, **Close out**.

Tabs:

### Overview

- Identity/contact/employment information.
- Allocation and current occupancy.
- Contract summary, rent, security deposit, responsibilities, notices, and renewals.
- Prominent alerts: ID expiry, rent overdue, contract expiring, notice due, missing documents.

### Rent schedule and payments

Schedule charge types:

- Monthly Rent.
- Security Deposit.
- Electricity & Water Deposit.
- Maintenance Deposit.
- Miscellaneous.
- Defect Civil.
- Defect Materials.
- Defect Plumbing.
- Defect Electrical.
- Other.

Rental line fields/table columns:

- Year and month.
- Due date.
- Charge type.
- Description.
- Expected amount.
- Paying amount.
- Balance.
- Currency.
- Payment status: Pending, Partially Paid, Paid, Waived, Cancelled, Close-out.
- Difference/adjustment flag and amount.
- Payment date, payment method, bank/account, debit/credit item, reference.
- Comments.
- Attachments.
- Invoice/receipt status.

Buttons and outcomes:

- **Generate monthly rent schedule** — preview monthly dates/total then create one pending monthly-rent line per month for the contract period.
- **Add charge/deposit** — creates a one-time charge for a selected type.
- **Edit** — modifies an unpaid/unposted line.
- **Record payment** — accepts payment amount/date/method/bank/item/reference/comments; supports partial payment and updates balance/status.
- **Add adjustment/difference** — creates a linked adjustment row with reason.
- **Upload attachment** — adds proof to the line.
- **View attachments**, **Download**, **Remove attachment**.
- **Delete unpaid line** — asks for confirmation; never deletes paid rows.
- **Waive line** — requires permission and a reason; preserves a visible record.
- **Create invoice/receipt** — allows row selection, previews and generates PDF, then marks rows invoiced.
- **Email invoice/receipt** — chooses recipient(s), subject/message, sends and logs result.

### Lease versions and renewal

- List all contract versions in newest-first order: sequence/version, start/end date, status, monthly rent, deposits, notice date, created by/date, and Actions.
- **View version** loads that agreement, deposits, charges, documents, and schedule without replacing the current version.
- **Renew lease** starts a new version prefilled from the current version.
- Renewal form lets the user change duration, dates, status, notice, rent, deposits, payment methods, descriptions, and documents.
- **Save renewal** preserves previous version and creates the new version.
- **Generate schedule** generates new schedule lines for this renewal only.
- Do not allow overlapping active contracts for the same unit.

### Close-out

Close-out fields:

- Closure date — required.
- Closure comments/reason — required.
- Final charge/refund lines, each with type, description, amount, currency, payment method, date, and reference.
- Types include monthly rent, security deposit refund, electricity/water deposit, maintenance deposit, defect civil, defect materials, defect plumbing, defect electrical, and other.
- Supporting documents/photos.

Buttons and outcomes:

- **Calculate settlement** — shows deposits held, unpaid rent, unpaid charges, defect deductions, and expected refundable amount. Users can make an authorised adjustment with a reason.
- **Generate close-out transactions** — creates pending final charge/refund schedule rows; does not yet deactivate the tenant.
- **Record final payment/refund** — posts the final transaction with payment details.
- **Complete close-out** — only enabled when each outstanding item is paid, waived, or explicitly approved; marks tenant inactive, ends occupancy, and sets the unit Available.
- **Cancel close-out** — keeps the tenant and lease active and does not delete generated records; staff can void drafts separately with audit history.

### Agreements

- Show tenant agreement templates available to the organization.
- Select agreement type: Tenant Agreement or Building/Owner Agreement where relevant.
- Preview populated placeholders before generation.
- Placeholders include tenant/owner name, organization name, contract term, start/end date, current date, monthly rent, deposits, and payment schedule.
- **Generate PDF** — produces and stores a signed/unsigned agreement PDF version.
- **View**, **Download**, **Print**, **Email**, and **Regenerate from template** buttons.
- Preserve every generated agreement and the source template/version used.

### Documents

- Group identity documents, lease-supporting documents, rental-row attachments, close-out documents, and agreements.
- Search/filter by document type, upload date, expiry date, and lease version.
- Buttons: **Upload**, **Preview**, **Download**, **Replace version**, **Edit metadata**, **Archive/Delete**.

### History

- Chronological timeline of profile updates, unit changes, lease versions, schedule generation, payments, invoices, reminders, close-out actions, and document changes.
- Filter by action type/user/date.
- **View details** shows old/new values and linked records.

---

# 5. Shared invoices, receipts, notifications, and reports

## Invoices and receipts

- Build an invoice/receipt from selected tenant-rent, owner-rent, or building-expense rows.
- Include organization identity, recipient, building/unit/tenant context, line items, totals, currency, payment information, references, and document number.
- Actions: **Preview**, **Print**, **Download PDF**, **Email**, **Void** (authorised users only), **View history**.
- Voiding must leave the original visible as voided and require a reason; it must not silently delete it.

## Notifications/reminders

- In-app and email reminders for tenant ID expiry, contract expiry, lease notice date, renewal date, due/overdue rent, incomplete close-out, subscription expiry, and owner lease renewal.
- Reminder list has **View record**, **Mark read**, **Snooze**, and **Dismiss**; dismissing requires a reason for critical reminders.

## Reports/exports

- Available units/buildings.
- Active/inactive tenant occupancy.
- Tenant rent due, paid, partially paid, overdue, and outstanding balances.
- Owner-building rent due/paid/outstanding.
- Building maintenance/expense by building, unit, type, and date range.
- Lease and tenant renewals due.
- Building cost and valuation summary.
- Organization subscription renewal list.
- Every report supports organization scope, filters, table view, print, CSV/Excel export, and PDF where required.

---

# 6. Important validation and safety requirements

- Organization codes, building codes, floor codes, and unit codes must be unique within their appropriate scope.
- A tenant cannot be allocated to an occupied, reserved, inactive, or archived unit.
- Contract start date must precede end date. Notice and renewal dates must be sensible relative to the contract period.
- Block overlapping active contracts for one unit unless an authorised user records an exception reason.
- Amounts cannot be negative unless the record is explicitly a refund/credit/adjustment.
- A payment cannot exceed the outstanding balance unless it is intentionally handled as an overpayment/credit.
- Paid/posted records cannot be silently edited or deleted; use reversal, credit note, or adjustment with audit history.
- Do not permanently delete records that have financial, lease, tenant, or document history.
- Validate uploaded file size and allowed types; scan files if your infrastructure supports it.
- Do not expose another organization’s records through search, export, documents, shared URLs, or direct page navigation.
- Every destructive action must show a confirmation dialog naming the record and outcome.

# 7. Suggested React page map

| Route/page purpose | Main screen |
| --- | --- |
| `/roles` | Role list and role setup modal/page |
| `/organizations` | Organization directory |
| `/organizations/:id` | Organization profile and tabs |
| `/buildings` | Building directory |
| `/buildings/new` | Create building |
| `/buildings/:id` | Building profile and tabs |
| `/buildings/:id/owner-lease` | Owner lease and building-rent workspace |
| `/buildings/:id/expenses` | Expense and maintenance workspace |
| `/tenants` | Tenant directory |
| `/tenants/new` | Tenant allocation/profile stepper |
| `/tenants/:id` | Tenant profile and tabs |
| `/tenants/:id/lease/:sequence` | Specific lease/renewal version |
| `/invoices/:id` | Invoice/receipt preview |
| `/reports/*` | Reports and exports |

This scope covers the current legacy functions while making the new React application safer and clearer for everyday users.
