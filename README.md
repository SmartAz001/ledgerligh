# Ledgerlight

Ledgerlight is split into a browser frontend and an authenticated HTTP API. Wallet case data is stored in PostgreSQL, not in the public frontend or on the API server's filesystem.

## Project layout

- `frontend/` — React/Vite sign-in page and private recovery register.
- `backend/` — Express API. Verifies Supabase access tokens and scopes every record to the signed-in user.
- `database/schema.sql` — PostgreSQL schema, row-level security, and indexes.

The app is designed for public hosting with private accounts. New users can create accounts; every account sees only its own records. It records public addresses and case references, not seed phrases, private keys, wallet passwords, or claimant documents. Signed-in users can export their records and activity as a JSON backup; keep that file in protected storage.

## Run locally

1. Create a Supabase project and run `database/schema.sql` in its SQL Editor. The app needs the `wallet_records` and `activity_events` tables from this file before register and activity requests will work.
2. In Supabase Authentication settings, enable email/password sign-in. Decide whether to require email confirmation.
3. Copy `frontend/.env.example` to `frontend/.env.local` and fill in the Supabase project URL, publishable key, and `http://localhost:3000` API URL.
4. Copy `backend/.env.example` to `backend/.env` and fill in the same Supabase URL and publishable key. The API validates each access token and forwards it to Supabase, where row-level security enforces ownership. No secret key is needed.
5. Start the API in one terminal:

   ```powershell
   cd backend
   npm.cmd install
   npm.cmd run dev
   ```

6. Start the frontend in another terminal:

   ```powershell
   cd frontend
   npm.cmd install
   npm.cmd run dev
   ```

Open the Vite URL printed in the frontend terminal (normally `http://localhost:5173`).

## Separate free hosting setup

This setup uses Cloudflare Pages for the public frontend, Render for the API, and Supabase for auth plus PostgreSQL.

### 1. Supabase

- Create a project, run `database/schema.sql`, and enable email/password authentication.
- Copy the project URL and publishable key for the frontend and API.
- Free projects can pause after a week of low activity and do not include the same backup features as paid plans. Keep an independent, protected backup process before entering real case records.

### 2. Backend on Render

- Create a **Blueprint** from the repository root; `render.yaml` defines the API service and prompts for its three environment values. The service root is `backend`; Render runs `npm install` and `npm start` and checks `/health`.
- Set `SUPABASE_URL` to the existing Supabase project URL and `SUPABASE_PUBLISHABLE_KEY` to its publishable key. Do not use a secret/service-role key.
- Set `FRONTEND_ORIGIN` to the exact HTTPS Cloudflare Pages origin (no trailing slash). Render prompts for this value when creating the Blueprint; use the Pages URL after Cloudflare creates the project, then redeploy the API if that value changes. Do not use a localhost origin in the public service.
- Render uses Node.js `24.24.0`, pinned in the Blueprint and `backend/.node-version`.

Render's free web service sleeps when idle and has ephemeral local storage. Ledgerlight doesn't rely on local files for records, but the API can take about a minute to wake after sleeping.

### 3. Frontend on Cloudflare Pages

- Create a Pages project from the same repository.
- Set the root directory to `frontend`, build command to `npm run build`, and output directory to `dist`.
- Add `VITE_API_URL` with the Render service URL, `VITE_SUPABASE_URL` with the Supabase project URL, and `VITE_SUPABASE_PUBLISHABLE_KEY` with the publishable key.
- Use the Render HTTPS URL for `VITE_API_URL`. `frontend/public/_redirects` sends unmatched SPA paths to `index.html`.
- After the Pages URL is assigned, set the backend's `FRONTEND_ORIGIN` to that exact origin (no trailing slash) and redeploy the backend.
- In Supabase Authentication URL Configuration, set the Site URL to the Cloudflare Pages HTTPS origin and add that origin to Redirect URLs. The app uses the same origin for password-recovery links; the reset email flow requires the deployed origin to be allowed.

## Security and limits

- The backend checks the Supabase access token on every data request and filters database reads, updates, and deletes by that user's ID.
- PostgreSQL row-level security limits records and activity to their owner. The frontend uses only the publishable key; the API forwards each verified user's access token so RLS also applies to server requests.
- The activity trail is useful for review but is not tamper-proof or a legal chain-of-custody system.
- Do not store wallet recovery secrets, passwords, sensitive claimant details, or evidence files here.
- Free hosting is suitable for a prototype. Render documents its free services as non-production; free database projects may pause and may not provide the backup guarantees needed for operational case records. Use a paid, backed-up service and a security review before relying on this for real recovery work.
