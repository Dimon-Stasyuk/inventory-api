# Inventory API

Inventory tracking API for a small shop. This is the project skeleton: it has a database connection and a health check, and no business logic yet.

Stack: TypeScript, Express, Drizzle ORM, SQLite.

## Run

Requires Node.js 26 or newer.

```sh
npm install
npm run dev
```

`GET http://localhost:3000/health` responds `200 {"status":"ok"}`, or `503 {"status":"error"}` when the database is unavailable.

## Commands

| Command               | Purpose                                      |
| --------------------- | -------------------------------------------- |
| `npm run dev`         | Start the server and restart it on changes   |
| `npm start`           | Start the server                             |
| `npm test`            | Run the tests                                |
| `npm run typecheck`   | Check types                                  |
| `npm run lint`        | Check formatting and lint rules              |
| `npm run format`      | Fix formatting and safe lint problems        |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |

## Configuration

Set environment variables, or copy `.env.example` to `.env`.

| Variable        | Default               | Purpose              |
| --------------- | --------------------- | -------------------- |
| `PORT`          | `3000`                | HTTP port            |
| `DATABASE_PATH` | `./data/inventory.db` | SQLite database file |

## Database

The server applies pending migrations from `drizzle/` when it starts, and does not start if one fails.

The database runs in WAL mode. While the server is running, recent data can be in the `-wal` file next to the database, so stop the server before you copy the database file.

## Errors

Error responses have this format, except for `/health`:

```json
{ "error": { "code": "NOT_FOUND", "message": "Route not found" } }
```

## Decisions

Architecture decisions are in [`docs/adr/`](docs/adr/).
