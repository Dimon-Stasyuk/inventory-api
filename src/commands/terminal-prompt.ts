import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { Prompt } from "./prompt.ts";

/** Asks in the terminal. Hidden answers are not shown while typing. */
export const terminalPrompt: Prompt = {
  ask: (question) => askLine(question, { hidden: false }),
  askHidden: (question) => askLine(question, { hidden: true }),
};

async function askLine(question: string, { hidden }: { hidden: boolean }) {
  if (!process.stdin.isTTY) {
    // Without a terminal the input cannot be hidden.
    throw new Error("Run this command in an interactive terminal");
  }

  return new Promise<string>((resolve, reject) => {
    const nowhere = new Writable({
      write: (_chunk, _encoding, done) => done(),
    });
    const readline = createInterface({
      input: process.stdin,
      output: hidden ? nowhere : process.stdout,
      terminal: true,
      historySize: 0,
    });
    let answered = false;
    // Ctrl+C and Ctrl+D close the interface without an answer.
    readline.once("close", () => {
      if (hidden || !answered) {
        process.stdout.write("\n");
      }
      reject(new Error("Cancelled"));
    });

    if (hidden) {
      process.stdout.write(question);
    }
    readline.question(hidden ? "" : question, (answer) => {
      answered = true;
      resolve(answer);
      readline.close();
    });
  });
}
