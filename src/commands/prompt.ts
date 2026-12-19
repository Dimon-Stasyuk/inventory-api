/** Asks the person who runs a command for input. */
export interface Prompt {
  ask(question: string): Promise<string>;
  /** Does not show what is typed. */
  askHidden(question: string): Promise<string>;
}

/** Asks for a new password twice, so that a typing mistake is noticed. */
export async function askNewPassword(prompt: Prompt) {
  const password = await prompt.askHidden("Password: ");
  const repeated = await prompt.askHidden("Repeat password: ");
  if (password !== repeated) {
    throw new Error("The passwords do not match");
  }
  return password;
}
