# Die and Block Purchase Portal (screens)

Prepress records die, emboss-block and foil-block orders here; the portal makes the POs, reads the
vendors' bills with Claude, checks them against the rate cards and makes the approval packet for
accounts. Built from "Die and Block Purchase Portal Build Spec.docx" (1 Dec 2026).

- **Screens:** this folder (React, Vite, TypeScript, Tailwind), a static site on Render (`render.yaml`).
- **Server:** the main CDC backend, `backend/src/die-block/`, at `https://cdcapi.onrender.com/api/die-block`.
  Its own MongoDB database (`MONGODB_URI_dieBlock`) and its own email + password users.

## Running on a laptop

```
cd "Die Block Portal"
npm ci
set VITE_API_BASE_URL=http://localhost:3001
npm run dev
```

with the backend running on port 3001 (`cd backend && npm run dev`). Left unset, `VITE_API_BASE_URL` is
`https://cdcapi.onrender.com`.

## Sign-in

`POST /api/die-block/auth/login` returns a token the screens keep in the browser and send as
`Authorization: Bearer`. Downloads and images (PO, bill scan, packet, Excel) cannot send that header, so
they carry a separate read-only link token (`?t=`, from `/auth/link-token`, refreshed every 4 hours).

Roles: prepress (orders, POs), coordinator (bills), admin (everything, users, vendors, rate cards).
The first admin is made from `DIE_BLOCK_ADMIN_EMAIL` / `DIE_BLOCK_ADMIN_PASSWORD` on the backend when the
portal has no users.

## Business data stays out of this repository

This repository and the backend's are public. Vendors, their rates and GSTINs, the company's details
and the dropdown lists are not in the code: they come from a private starting-data file the backend reads
on its first start (`DIE_BLOCK_SEED_FILE`, by default the Render Secret File
`/etc/secrets/die-block-seed.json`; format in `backend/src/die-block/seed.js`), and are edited on the
Vendors, Rate cards and Settings screens after that.

The tests use made-up vendors and rates (`backend/src/die-block/tests/fixtures/test-seed.json`). Checks on the
real sample keylines, bills and register run only where `tests/fixtures/private` is present; that folder
is never committed.
