# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Start dev server (Vite HMR)
npm run build     # Production build
npm run preview   # Preview production build locally
```

No test runner is configured.

## Architecture

**SplitEasy** is a Splitwise-style expense sharing app built with React + Vite, using Supabase as the backend (auth + database).

### Data flow
All data fetching and mutations go directly through the Supabase JS client (`src/lib/supabase.js`) — there is no intermediate API layer. Pages call `supabase.from(...)` directly.

### Auth
`src/context/AuthContext.jsx` wraps the entire app and exposes `{ user, loading, signUp, signIn, signOut }` via `useAuth()`. `src/components/ProtectedRoute.jsx` gates authenticated routes.

### Routes
- `/` — `AuthPage` (sign in / sign up)
- `/dashboard` — `Dashboard` (list and create groups)
- `/group/:id` — `GroupPage` (expenses, balances, members for one group)

### Database schema (Supabase)
Five tables with RLS enabled:
- `profiles` — extends `auth.users`; auto-created via trigger on signup
- `groups` — has `base_currency` (default GBP)
- `group_members` — junction between groups and profiles
- `expenses` — belongs to a group; has `paid_by`, `amount`, `currency`
- `expense_participants` — per-user share of an expense (`share_amount`)

Schema is in `supabase-schema.sql` and must be applied manually in the Supabase SQL editor.

### Currency handling
Exchange rates are static approximations relative to GBP, defined at the top of `GroupPage.jsx` as `RATES_TO_GBP`. Balance calculations convert all expense amounts to the group's `base_currency` using these rates. The comment in the file notes live API rates are a planned future replacement.

### Styling
All styles are plain JS objects defined as `const styles = { ... }` at the bottom of each page file — no CSS modules or Tailwind. The design uses a dark theme (`#0f0f13` background) with a teal-to-blue gradient accent (`#6ee7b7` → `#3b82f6`).
