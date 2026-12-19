# Inventory API

Inventory tracking API for a small shop. Employees sign in and an admin manages them. There are no stock endpoints yet.

Stack: TypeScript, Express, Drizzle ORM, SQLite.

## Run

Requires Node.js 26 or newer.

```sh
npm install
npm run admin:create
npm run dev
```

`npm run admin:create` asks for the username and password of the first admin. There is no default admin and no public registration. The admin creates the other employees through the API.

`GET http://localhost:3000/health` responds `200 {"status":"ok"}`, or `503 {"status":"error"}` when the database is unavailable.

## Commands

| Command                         | Purpose                                           |
| ------------------------------- | ------------------------------------------------- |
| `npm run dev`                   | Start the server and restart it on changes        |
| `npm start`                     | Start the server                                  |
| `npm run admin:create`          | Create an admin                                   |
| `npm run employee:set-password` | Set an employee's password and end their sessions |
| `npm test`                      | Run the tests                                     |
| `npm run typecheck`             | Check types                                       |
| `npm run lint`                  | Check formatting and lint rules                   |
| `npm run format`                | Fix formatting and safe lint problems             |
| `npm run db:generate`           | Generate a migration from `src/db/schema.ts`      |

`admin:create` and `employee:set-password` need an interactive terminal, because they ask for the password with hidden input. They use the same configuration as the server, apply pending migrations first, and can run while the server is running. If the only admin forgets their password, use `employee:set-password`. It does not activate a deactivated employee.

## Employees and access

An employee is an admin or a storekeeper. An admin manages the employees and can also do everything a storekeeper can.

| Endpoint                         | Access       | Request                        | Success                              |
| -------------------------------- | ------------ | ------------------------------ | ------------------------------------ |
| `GET /health`                    | public       | none                           | 200                                  |
| `POST /auth/login`               | public       | `username`, `password`         | 200, `employee`, sets the cookie     |
| `POST /auth/logout`              | any employee | none                           | 204, clears the cookie               |
| `GET /auth/me`                   | any employee | none                           | 200, `employee`                      |
| `GET /employees`                 | admin        | none                           | 200, `employees`, also deactivated   |
| `POST /employees`                | admin        | `username`, `password`, `role` | 201, `employee`                      |
| `PUT /employees/:id/password`    | admin        | `password`                     | 204, ends the employee's sessions    |
| `POST /employees/:id/deactivate` | admin        | none                           | 200, `employee`, ends their sessions |
| `POST /employees/:id/activate`   | admin        | none                           | 200, `employee`                      |

Request and response bodies are JSON. An employee has `id`, `username` and `role` (`admin` or `storekeeper`), and in the `/employees` endpoints also `active`.

- A username has 3-32 Latin letters, digits, `.`, `_` or `-`, in any letter case. A password has 12-128 characters.
- A session lasts seven days from login. Its cookie is `Secure`, so browsers need HTTPS, except on `http://localhost` in Chrome and Firefox. The frontend must have the same origin as the API.
- After 5 failed logins in a row, login for that username is refused for a minute.

### Adding endpoints

Routes mounted after `requireSession` in `src/app.ts` require a session. To make one admin-only, put `requireAdmin` first in the route, before `express.json()`, so that the role is checked before the input. If the route writes after waiting for the body or other work, call `recheckSession` in the same transaction as the write: the employee may have been deactivated in the meantime.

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

| Status | Code                     | When                                                             |
| ------ | ------------------------ | ---------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`       | The request is malformed, or a field is missing or breaks a rule |
| 401    | `UNAUTHENTICATED`        | The session is missing, unknown or expired                       |
| 401    | `INVALID_CREDENTIALS`    | Wrong username or password, or a deactivated employee            |
| 403    | `FORBIDDEN`              | A storekeeper calls an admin-only endpoint                       |
| 404    | `NOT_FOUND`              | The route does not exist                                         |
| 404    | `EMPLOYEE_NOT_FOUND`     | No employee has this id                                          |
| 409    | `USERNAME_TAKEN`         | The username exists, also on a deactivated employee              |
| 409    | `CANNOT_DEACTIVATE_SELF` | An admin tries to deactivate themselves                          |
| 429    | `TOO_MANY_ATTEMPTS`      | Login for this username is refused; see `Retry-After`            |
| 500    | `INTERNAL_ERROR`         | Unexpected failure                                               |

## Decisions

Architecture decisions are in [`docs/adr/`](docs/adr/).
