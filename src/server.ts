import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/client.ts";

function start() {
  const config = loadConfig(process.env);
  const database = openDatabase(config.databasePath);

  const server = createApp(database.db).listen(config.port, (error) => {
    if (error) {
      fail(error);
    }
    console.log(`Listening on http://localhost:${config.port}`);
  });

  const shutDown = () => {
    console.log("Shutting down");
    server.close(() => database.close());
  };
  process.once("SIGINT", shutDown);
  process.once("SIGTERM", shutDown);
}

function fail(error: unknown): never {
  const reason = error instanceof Error ? error.message : error;
  console.error("Server failed to start:", reason);
  process.exit(1);
}

try {
  start();
} catch (error) {
  fail(error);
}
