export function loadConfig(env: NodeJS.ProcessEnv) {
  const port = env.PORT ?? "3000";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error(
      `PORT must be a whole number from 1 to 65535, got "${port}"`,
    );
  }

  const databasePath = env.DATABASE_PATH ?? "./data/inventory.db";
  if (databasePath === "") {
    // SQLite treats an empty path as a temporary database and loses the data.
    throw new Error("DATABASE_PATH must not be empty");
  }

  return { port: Number(port), databasePath };
}
