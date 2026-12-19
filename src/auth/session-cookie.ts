import type { CookieOptions, Request, Response } from "express";
import { SESSION_LIFETIME_MS } from "./sessions.ts";

const NAME = "session";

const ATTRIBUTES: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "strict",
  path: "/",
};

export function readSessionCookie(req: Request) {
  const prefix = `${NAME}=`;
  return req.headers.cookie
    ?.split(";")
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(prefix))
    ?.slice(prefix.length);
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(NAME, token, { ...ATTRIBUTES, maxAge: SESSION_LIFETIME_MS });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(NAME, ATTRIBUTES);
}
