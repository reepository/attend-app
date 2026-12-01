# Contributing

Contributions are welcome!

## Development Workflow

1. Fork and clone the repository.
2. Copy `.env.example` to `.env` and fill in your local/Neon PostgreSQL credentials.
3. Install dependencies (`npm install`) and push the schema (`npx drizzle-kit push`).
4. Make your changes and add/update Vitest unit tests in `tests/`.
5. Verify everything passes before opening a pull request:
   ```bash
   npm test
   npm run build
   ```

