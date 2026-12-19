import type { Db } from "../db/client.ts";
import {
  employeeNotFound,
  findEmployeeByUsername,
  parsePassword,
  parseUsername,
  setEmployeePassword,
} from "../employees/employees.ts";
import { askNewPassword, type Prompt } from "./prompt.ts";

/** Sets an employee's password and returns the message to print. */
export async function setPassword(db: Db, prompt: Prompt) {
  const username = parseUsername(await prompt.ask("Username: "));
  const employee = findEmployeeByUsername(db, username);
  if (!employee) {
    throw employeeNotFound();
  }
  const password = parsePassword(await askNewPassword(prompt));
  await setEmployeePassword(db, employee.id, password);
  return `Password of "${username}" changed`;
}
