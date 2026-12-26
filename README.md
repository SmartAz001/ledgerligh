# Ledgerlight

Ledgerlight is split into a browser frontend and an authenticated HTTP API. Wallet case data is stored in PostgreSQL, not in the public frontend or on the API server's filesystem.

## Project layout

- `frontend/` — React/Vite sign-in page and private recovery register.
- `backend/` — Express API. Verifies Supabase access tokens and scopes every record to the signed-in user.
- `database/schema.sql` — PostgreSQL schema, row-level security, and indexes.

The app is designed for public hosting with private accounts. New users can create accounts; every account sees only its own records. It records public addresses and case references, not seed phrases, private keys, wallet passwords, or claimant documents.

## Run locally

1. Create a Supabase project and run `database/schema.sql` in its SQL Editor.
2. In Supabase Authentication settings, enable email/password sign-in. Decide whether to require email confirmation.
3. Copy `frontend/.env.example` to `frontend/.env.local` and fill in the Supabase project URL, public anon key, and `http://localhost:3000` API URL.
4. Copy `backend/.env.example` to `backend/.env`. Fill in the same Supabase URL and anon key, plus the **service role key**. Keep the service role key only in this backend environment file or a hosting provider's server-side secret settings.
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
- Copy the project URL and public anon key for the frontend and API.
- Copy the service role key for the API only. Do not put it in frontend environment variables or source control.
- Free projects can pause after a week of low activity and do not include the same backup features as paid plans. Keep an independent, protected backup process before entering real case records.

### 2. Backend on Render

- Create a **Blueprint** from the repository root; `render.yaml` defines the API service and prompts for its four environment values. The service root is `backend`; Render runs `npm install` and `npm start` and checks `/health`.
- Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `FRONTEND_ORIGIN` in Render's environment settings. Initially use `http://localhost:5173` for the origin; replace it with the Cloudflare Pages URL after publishing the frontend.
- `NODE_VERSION` is set to `26.15.1` in the Blueprint.

Render's free web service sleeps when idle and has ephemeral local storage. Ledgerlight doesn't rely on local files for records, but the API can take about a minute to wake after sleeping.

### 3. Frontend on Cloudflare Pages

- Create a Pages project from the same repository.
- Set the root directory to `frontend`, build command to `npm run build`, and output directory to `dist`.
- Add `VITE_API_URL` with the Render service URL, `VITE_SUPABASE_URL` with the Supabase project URL, and `VITE_SUPABASE_ANON_KEY` with the public anon key.
- After the Pages URL is assigned, set the backend's `FRONTEND_ORIGIN` to that exact origin (no trailing slash) and redeploy the backend.

## Security and limits

- The backend checks the Supabase access token on every data request and filters database reads, updates, and deletes by that user's ID.
- PostgreSQL row-level security is enabled with no browser access policies. The service role key is used only by the API after token validation.
- The activity trail is useful for review but is not tamper-proof or a legal chain-of-custody system.
- Do not store wallet recovery secrets, passwords, sensitive claimant details, or evidence files here.
- Free hosting is suitable for a prototype. Render documents its free services as non-production; free database projects may pause and may not provide the backup guarantees needed for operational case records. Use a paid, backed-up service and a security review before relying on this for real recovery work.
