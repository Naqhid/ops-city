# CityApp full-stack package status

This package combines the current React + TypeScript frontend and Node.js + Express + MySQL backend scaffold.

## Database safety
- The existing local database is expected to have already been created from the user's SQL Server-to-MySQL conversion.
- Do not re-import `Avion.sql` or overwrite existing records.
- No speculative schema-changing migration is included. `backend/database/migrations/README.md` explains how to add verified migrations.
- `backend/database/migrate.js` runs only numbered `.sql` migration files that are explicitly placed in the migrations directory. It does not run on server startup.

## Important integration status
The backend includes health, authentication, organization-scoped dashboard and CRUD routes, role permissions, activity history, lease/schedule workflows, property expenses, documents, reminders, agreements, and invoice APIs. The frontend is integrated for the core organizations, users, roles, buildings, tenants, leases, expenses, invoices, reports, and notifications surfaces.

Remaining work should be production hardening and database/migration verification rather than greenfield page implementation. Run migrations, back up the database, build the frontend, and test each workflow against a real MySQL instance before deployment.

## Run locally
1. Configure `backend/.env` using `backend/.env.example`, including the exact existing database name and credentials.
2. In `backend/`, run `npm install` and `npm run dev`.
3. Check `http://localhost:4000/api/health`.
4. In the project root, set `VITE_API_URL=http://localhost:4000/api` in `.env`.
5. Run `npm install` and `npm run dev` in the root.

Never commit `.env` credentials. Back up MySQL before applying any future migration.
