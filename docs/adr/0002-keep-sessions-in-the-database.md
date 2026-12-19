# Keep sessions in the database

Employees sign in from a browser, and the server keeps each session as a database row that a random token in an httpOnly cookie points to. We chose this over a signed token such as a JWT because logout and employee deactivation must take effect immediately, and a signed token stays valid until it expires.

## Consequences

- Every authenticated request reads the database.
- The database stores only a hash of the token, so a leaked database file does not contain usable sessions.
- A session ends seven days after login and is not extended by activity, so employees sign in again at least once a week.
