import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const argon2Async = promisify(argon2);

const PARAMETERS = { memory: 19 * 1024, passes: 2, parallelism: 1 };
const SALT_LENGTH = 16;
const HASH_LENGTH = 32;

const STORED_FORMAT =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/;

/** Hashes a password into a string that also holds the salt and parameters. */
export async function hashPassword(password: string) {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await argon2Async("argon2id", {
    ...PARAMETERS,
    message: password,
    nonce: salt,
    tagLength: HASH_LENGTH,
  });
  const { memory, passes, parallelism } = PARAMETERS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [, memory, passes, parallelism, salt, hash] =
    STORED_FORMAT.exec(stored) ?? [];
  if (!salt || !hash) {
    throw new Error("The stored password hash has an unknown format");
  }
  const expected = Buffer.from(hash, "base64");
  const actual = await argon2Async("argon2id", {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    message: password,
    nonce: Buffer.from(salt, "base64"),
    tagLength: expected.length,
  });
  return timingSafeEqual(actual, expected);
}
