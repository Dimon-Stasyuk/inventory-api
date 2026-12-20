# Inventory API

Inventory tracking API for a small shop. Employees can sign in and out, create and list products, record receipts and withdrawals of goods, and see the movement history of a product. An admin can also edit, deactivate and activate products, adjust the stock to a counted quantity, correct the latest movement of a product, create and list employees, set their passwords, and deactivate and activate them.

Stack: TypeScript, Express, Drizzle ORM, SQLite.

## Run

Requires Node.js 26 or newer.

```sh
npm install
npm run admin:create
npm run dev
```

`npm run admin:create` asks for the username and password of the first admin. There is no default admin and no public registration.

`GET http://localhost:3000/health` responds `200 {"status":"ok"}`, or `503 {"status":"error"}` when the database is unavailable.

## Commands

| Command                         | Purpose                                      |
| ------------------------------- | -------------------------------------------- |
| `npm run dev`                   | Start the server and restart it on changes   |
| `npm start`                     | Start the server                             |
| `npm run admin:create`          | Create an admin                              |
| `npm run employee:set-password` | Set an employee's password                   |
| `npm test`                      | Run the tests                                |
| `npm run typecheck`             | Check types                                  |
| `npm run lint`                  | Check formatting and lint rules              |
| `npm run format`                | Fix formatting and safe lint problems        |
| `npm run db:generate`           | Generate a migration from `src/db/schema.ts` |

`admin:create` also works when admins already exist. `employee:set-password` asks for the username of an existing employee and a new password, and ends all their sessions. It does not activate a deactivated employee. It restores access when the only admin forgets their password.

Both commands need an interactive terminal, because they ask for the password twice with hidden input. They use the same configuration as the server, apply pending migrations first, and can run while the server is running. On invalid input, a taken username or an unknown employee, they print the reason, change nothing and exit with a non-zero code.

## Signing in and out

| Endpoint            | Access       | Request                | Success                          |
| ------------------- | ------------ | ---------------------- | -------------------------------- |
| `POST /auth/login`  | public       | `username`, `password` | 200, `employee`, sets the cookie |
| `POST /auth/logout` | any employee | none                   | 204, clears the cookie           |
| `GET /auth/me`      | any employee | none                   | 200, `employee`                  |

Request and response bodies are JSON. An `employee` has `id`, `username` and `role` (see [Roles](#roles)).

- A username has 3-32 Latin letters, digits, `.`, `_` or `-`, in any letter case. A password has 12-128 characters.
- A session lasts seven days from login, and activity does not extend it. An employee can have several sessions at once.
- Logout ends only the current session. A successful login with a valid session cookie replaces that session with a new one.
- After 5 consecutive failed logins for one username, login for it responds 429 for 1 minute, even with the correct password. The `Retry-After` header holds the number of seconds to wait. Unknown usernames are limited in the same way.
- A successful login or the end of that minute resets the count. Fewer than 5 failures are forgotten 15 minutes after the last one. The counts are kept in memory, so a restart resets them too.
- Each successful login deletes expired sessions from the database.
- The `session` cookie is `Secure`, so browsers need HTTPS, except on `http://localhost` in Chrome and Firefox. The frontend must have the same origin as the API.

### Default access rule

Only `GET /health` and `POST /auth/login` work without a session. Everything else responds 401, including unknown paths. Mount new routes after `requireSession` in `src/app.ts`, and they require a session with no extra work.

## Roles

Every employee has one role:

- **Admin** (`admin`): manages the other employees, edits, deactivates and activates products, records adjustments, corrects movements, and can do everything a storekeeper can.
- **Storekeeper** (`storekeeper`): works with the stock, and does not manage employees, edit, deactivate or activate products, record adjustments or correct movements.

Endpoints are available to both roles by default. To make one admin-only, put `requireAdmin` in its route definition, before the body parser. A storekeeper then gets 403, whatever the input is.

## Managing employees

| Endpoint                         | Access | Request                        | Success          |
| -------------------------------- | ------ | ------------------------------ | ---------------- |
| `GET /employees`                 | admin  | none                           | 200, `employees` |
| `POST /employees`                | admin  | `username`, `password`, `role` | 201, `employee`  |
| `PUT /employees/:id/password`    | admin  | `password`                     | 204              |
| `POST /employees/:id/deactivate` | admin  | none                           | 200, `employee`  |
| `POST /employees/:id/activate`   | admin  | none                           | 200, `employee`  |

In these responses an `employee` also has the boolean `active`.

A new employee can sign in right away. The username is stored in lower case, so `Ivan` and `ivan` are the same username. `employees` is an array of all employees, including deactivated ones, in the order they were created.

Setting a password ends all sessions of that employee, so an admin who changes their own password is signed out too. The new password follows the same rules as in [Signing in and out](#signing-in-and-out). It does not activate a deactivated employee.

Deactivating an employee ends all their sessions immediately, and a login then responds as if the password were wrong. Their record stays, and their username stays taken. After activation they sign in with their existing password. Both actions succeed and change nothing when the employee already has that status. Admins cannot deactivate themselves, so there is always an active admin.

## Products

| Endpoint                        | Access       | Request                | Success         |
| ------------------------------- | ------------ | ---------------------- | --------------- |
| `GET /products`                 | any employee | none                   | 200, `products` |
| `POST /products`                | any employee | `name`, `unit`         | 201, `product`  |
| `PATCH /products/:id`           | admin        | `name`, `unit` or both | 200, `product`  |
| `POST /products/:id/deactivate` | admin        | none                   | 200, `product`  |
| `POST /products/:id/activate`   | admin        | none                   | 200, `product`  |

A `product` has `id`, `sku`, `name`, `unit`, `stock` (the quantity that the shop has now) and the boolean `active`. `stock` is 0 until the first [movement](#stock-movements). `products` is an array of all products, including deactivated ones, in the order they were created.

- The system assigns the SKU: `P-` and the product id padded to six digits, for example `P-000001`. It never changes and is never reused.
- A name has 1-200 characters in any script. Outer spaces are removed, and repeated spaces are reduced to one.
- Names that differ only in letter case or extra spaces are the same name, so the second one is refused.
- A unit is `pcs` (pieces), `kg` (kilograms), `l` (litres) or `m` (metres).

`PATCH /products/:id` changes the fields that are sent and leaves the others unchanged. At least one of them is required, and they follow the same rules as for a new product.

- The name can be changed at any time, but not to the name of another product. Changing only the letter case of the product's own name is allowed.
- The unit can be changed only while the product has no movements. After that, a different unit gets 409 `UNIT_LOCKED`, even when the stock is 0. Sending the current unit is allowed.
- A refused request changes nothing, also when only one of the two fields is refused.

An admin deactivates a product that the shop no longer keeps, and can activate it again.

- Only a product with a stock of 0 can be deactivated. Otherwise the request gets 409 `PRODUCT_HAS_STOCK`.
- A deactivated product takes no receipts, withdrawals, adjustments or corrections: they get 409 `PRODUCT_DEACTIVATED` and change nothing. After activation it takes them again.
- Its history can still be read, its name can still be changed, and the name stays taken.
- Both actions succeed and change nothing when the product already has that status.

## Stock movements

| Endpoint                                           | Access       | Request                                  | Success                     |
| -------------------------------------------------- | ------------ | ---------------------------------------- | --------------------------- |
| `GET /products/:id/movements?before=<id>`          | any employee | none                                     | 200, `movements`            |
| `POST /products/:id/receipts`                      | any employee | `quantity`, optional `comment`           | 201, `movement` and `stock` |
| `POST /products/:id/withdrawals`                   | any employee | `quantity`, `reason`, optional `comment` | 201, `movement` and `stock` |
| `POST /products/:id/adjustments`                   | admin        | `actualStock`, `comment`                 | 201, `movement` and `stock` |
| `PUT /products/:id/movements/:movementId/quantity` | admin        | `quantity`                               | 200, `movement` and `stock` |

Stock changes only through movements. A receipt brings a quantity of one product into stock, and a withdrawal takes it out. An [adjustment](#adjustments) brings the stock in line with what an admin has counted. The `stock` in the response is the new stock of that product.

A `movement` has `id`, `type` (`receipt`, `withdrawal` or `adjustment`), `quantity` (positive for receipts and withdrawals, signed for adjustments), `reason` (`null` except for a withdrawal), `comment`, `employee` (`id` and `username` of who recorded it), `createdAt` (ISO 8601, UTC) and `changes` (its [corrections](#corrections), empty when there are none). The server sets the employee and the time.

- The quantity of a receipt or withdrawal is a JSON number greater than 0 and at most 1,000,000.
- For `pcs` a quantity must be a whole number. For other units it can have up to 3 decimal places. A more precise quantity is refused, not rounded.
- A withdrawal needs a reason: `sale`, `damage`, `loss` or `other`.
- A withdrawal can take the whole stock, but not more: a larger one gets 409 `INSUFFICIENT_STOCK` and records nothing.
- A comment has at most 500 characters. Outer spaces are removed, and an empty comment is returned as `null`. Sending `null` is the same as sending no comment. An adjustment requires a comment.
- A request sent twice is recorded twice.

### Adjustments

An admin sends the counted quantity as `actualStock`, and the stock becomes that number. The server records the difference as a movement: its `quantity` is negative when the stock goes down and positive when it goes up.

- `actualStock` is a JSON number from 0 to 1,000,000, with the same precision rules as other quantities.
- `comment` is required and cannot be empty, so that the history explains the change.
- An `actualStock` equal to the current stock gets 409 `STOCK_UNCHANGED` and records nothing.

### Corrections

An admin can correct the quantity of a receipt or withdrawal while it is the latest movement of its product. Later movements of other products do not matter. Only the quantity changes: the type, reason, comment, employee and time stay as they were.

`changes` lists the corrections of a movement, oldest first. Each has `oldQuantity`, `newQuantity`, `employee` (`id` and `username` of who made the correction) and `changedAt` (ISO 8601, UTC).

- The new quantity follows the same rules as when a movement is recorded.
- A movement can be corrected several times. Sending its current quantity succeeds and adds no change.
- A corrected withdrawal can take at most the stock there was before it: a larger one gets 409 `INSUFFICIENT_STOCK` and changes nothing.
- A movement that is no longer the latest gets 409 `MOVEMENT_NOT_LATEST`. Record an [adjustment](#adjustments) instead.
- An adjustment cannot be corrected and gets 409 `ADJUSTMENT_NOT_EDITABLE`, also when it is not the latest movement. Record another adjustment instead.
- Any correction for a [deactivated product](#products) gets 409 `PRODUCT_DEACTIVATED`, whichever movement it is for.

### Movement history

`movements` is an array of up to 50 movements of the product, newest first. It is empty for a product without movements. A movement keeps its `employee` after that employee is deactivated.

To load the next page, send the `id` of the last movement you received as `before`: the response then has only older movements. Fewer than 50 movements means there are no more. Without `before`, the response starts from the newest movement. A `before` that cannot be an id gets 400.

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

| Status | Code                      | When                                                             |
| ------ | ------------------------- | ---------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`        | The request is malformed, or a field is missing or breaks a rule |
| 401    | `UNAUTHENTICATED`         | The session is missing, unknown or expired                       |
| 401    | `INVALID_CREDENTIALS`     | Wrong username or password, or a deactivated employee            |
| 403    | `FORBIDDEN`               | A storekeeper calls an admin-only endpoint                       |
| 404    | `NOT_FOUND`               | The route does not exist                                         |
| 404    | `EMPLOYEE_NOT_FOUND`      | No employee has this id                                          |
| 404    | `PRODUCT_NOT_FOUND`       | No product has this id                                           |
| 404    | `MOVEMENT_NOT_FOUND`      | This product has no movement with this id                        |
| 409    | `USERNAME_TAKEN`          | The username already exists, also on a deactivated employee      |
| 409    | `CANNOT_DEACTIVATE_SELF`  | An admin tries to deactivate themselves                          |
| 409    | `PRODUCT_NAME_TAKEN`      | Another product has this name, also a deactivated one            |
| 409    | `UNIT_LOCKED`             | The unit of a product with movements would change                |
| 409    | `PRODUCT_HAS_STOCK`       | A product with stock would be deactivated                        |
| 409    | `PRODUCT_DEACTIVATED`     | A movement or correction for a deactivated product               |
| 409    | `INSUFFICIENT_STOCK`      | A new or corrected withdrawal is larger than the stock before it |
| 409    | `MOVEMENT_NOT_LATEST`     | The corrected movement is not the latest of its product          |
| 409    | `ADJUSTMENT_NOT_EDITABLE` | An adjustment would be corrected                                 |
| 409    | `STOCK_UNCHANGED`         | The counted stock equals the current stock                       |
| 429    | `TOO_MANY_ATTEMPTS`       | Login for this username is temporarily refused                   |
| 500    | `INTERNAL_ERROR`          | Unexpected failure                                               |

## Decisions

Architecture decisions are in [`docs/adr/`](docs/adr/).
