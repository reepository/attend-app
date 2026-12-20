## Development

This project uses **Next.js 16 (App Router + Turbopack)**, **React 19**, **Tailwind CSS v4**, **shadcn/ui (Base UI)**, and **Drizzle ORM (Neon Postgres)**.

Common commands:

```bash
npm run dev        # Start Next.js dev server
npm run lint       # Run ESLint
npm run typecheck  # Run tsc --noEmit
npm test           # Run Vitest unit tests
npm run build      # Production build
```

## Architecture & Conventions

- **Feature-based structure:** Keep `src/app/` thin (routing, layouts, API route handlers). Place domain UI, server actions, and services under `src/features/<feature>/` and import across features only through each feature's `index.ts`.
- **Dependency direction:** `app → features → shared (components/ui, lib, hooks)`. Shared code must never import from `features/`.
- **Naming:** Use `kebab-case` for component filenames and `@/` path aliases instead of deep relative imports.
- **UI consistency:** Use shadcn/ui components (`src/components/ui/*`), `h-8` for non-form toolbar/filter controls, `text-xs` (`12px`) minimum font size, `tabular-nums` sans-serif for numbers/codes (avoid monospace fonts), and `moment` helpers from `@/lib/date` for date formatting.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
