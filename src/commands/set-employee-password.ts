import type { Db } from "../db/client.ts";
import {
  employeeNotFound,
  findEmployeeByUsername,
  parsePassword,
  setPassword,
} from "../employees/employees.ts";
import { askNewPassword, type Prompt } from "./prompt.ts";

/** Sets an employee's password and returns the message to print. */
export async function setEmployeePassword(db: Db, prompt: Prompt) {
  const employee = findEmployeeByUsername(db, await prompt.ask("Username: "));
  if (!employee) {
    throw employeeNotFound("No employee has this username");
  }
  const password = parsePassword(await askNewPassword(prompt));
  await setPassword(db, employee.id, password);
  return `Password of "${employee.username}" changed`;
}
