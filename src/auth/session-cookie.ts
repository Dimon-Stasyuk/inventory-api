import type { Request, Response } from "express";
import { SESSION_LIFETIME_MS } from "./sessions.ts";

const NAME = "session";

export function readSessionCookie(req: Request) {
  const prefix = `${NAME}=`;
  return req.headers.cookie
    ?.split(";")
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(prefix))
    ?.slice(prefix.length);
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_LIFETIME_MS,
  });
}
