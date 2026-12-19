import { loadConfig } from "../config.ts";
import { type Db, openDatabase } from "../db/client.ts";
import type { Prompt } from "./prompt.ts";
import { terminalPrompt } from "./terminal-prompt.ts";

/** Runs a command from the terminal on the configured database. */
export async function runCommand(
  command: (db: Db, prompt: Prompt) => Promise<string>,
) {
  try {
    const database = openDatabase(loadConfig(process.env).databasePath);
    try {
      console.log(await command(database.db, terminalPrompt));
    } finally {
      database.close();
    }
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
