import type { Db } from "../db/client.ts";
import {
  createEmployee,
  parsePassword,
  parseUsername,
} from "../employees/employees.ts";
import { askNewPassword, type Prompt } from "./prompt.ts";

/** Creates an admin and returns the message to print. */
export async function createAdmin(db: Db, prompt: Prompt) {
  const username = parseUsername(await prompt.ask("Username: "));
  const password = parsePassword(await askNewPassword(prompt));
  await createEmployee(db, { username, password, role: "admin" });
  return `Admin "${username}" created`;
}
