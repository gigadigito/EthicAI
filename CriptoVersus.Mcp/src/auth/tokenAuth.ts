import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

import type { AppConfig } from "../config.js";
import { PROVISIONED_TOKEN_OWNER, type DatabaseStore } from "../db/database.js";
import {
  ConfigurationError,
  NotFoundError,
  UnauthorizedError,
  ValidationError
} from "../utils/errors.js";

type AuthenticatedLocals = {
  walletAddress?: string;
  sessionTokenHash?: string;
  authKind?: "session" | "mcp-admin" | "mcp-wallet" | "mcp-developer" | "mcp-public" | "mcp-open";
  /** Internal, non-sensitive credential identifier ("admin", "token:<id>", "session", "anonymous"). */
  credentialId?: string;
  /** Daily tool quota applicable to this credential. */
  dailyLimit?: number;
};

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Constant-time string comparison via digest comparison, resistant to timing
 * attacks even when the inputs have different lengths.
 */
export function timingSafeStringEquals(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(a).digest();
  const digestB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

// Phase 0 cannot recognize CLI credentials, including expired ones, during rollback.
export function hashProvisionedToken(token: string): string {
  return hashToken(`provisioned\0${token}`);
}

export function generateSessionToken(): string {
  return `cv_session_${crypto.randomBytes(24).toString("hex")}`;
}

export function generateMcpToken(prefix: string): string {
  return `${prefix}${crypto.randomBytes(24).toString("hex")}`;
}

export function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new UnauthorizedError("Missing bearer token.");
  }

  const match = /^Bearer +([^\s,]+)$/i.exec(authHeader);
  if (!match) {
    throw new UnauthorizedError("Missing bearer token.");
  }

  return match[1];
}

export function sanitizeTokenName(name: string | undefined): string {
  const sanitized = (name ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  return sanitized || "MCP Token";
}

export function createSessionAuthMiddleware(store: DatabaseStore) {
  return (req: Request, res: Response<unknown, AuthenticatedLocals>, next: NextFunction): void => {
    try {
      const token = extractBearerToken(req.header("authorization"));
      const nowIso = new Date().toISOString();
      const session = store.findValidSession(hashToken(token), nowIso);

      if (!session) {
        throw new UnauthorizedError("Session token is missing, expired, or invalid.");
      }

      res.locals.walletAddress = session.wallet_address;
      res.locals.sessionTokenHash = session.session_token_hash;
      res.locals.authKind = "session";
      res.locals.credentialId = "session";
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createMcpAuthMiddleware(config: AppConfig, store: DatabaseStore, now: () => Date) {
  return (req: Request, res: Response<unknown, AuthenticatedLocals>, next: NextFunction): void => {
    try {
      const authHeader = req.header("authorization");

      if (config.publicAccess.enabled && authHeader === undefined) {
        res.locals.authKind = "mcp-public";
        next();
        return;
      }

      if (config.isOpenMode && authHeader === undefined) {
        res.locals.authKind = "mcp-open";
        res.locals.credentialId = "anonymous";
        res.locals.dailyLimit = config.tokenDefaultDailyLimit;
        next();
        return;
      }

      const token = extractBearerToken(authHeader);

      if (config.authToken && timingSafeStringEquals(token, config.authToken)) {
        res.locals.authKind = "mcp-admin";
        res.locals.credentialId = "admin";
        res.locals.dailyLimit = config.adminDailyLimit;
        next();
        return;
      }

      const nowIso = now().toISOString();
      const record = store.findValidMcpToken(hashToken(token), nowIso)
        ?? store.findValidMcpToken(hashProvisionedToken(token), nowIso);
      if (!record) {
        throw new UnauthorizedError("Missing or invalid bearer token.");
      }

      store.touchMcpToken(record.id, nowIso);
      res.locals.authKind = record.wallet_address === PROVISIONED_TOKEN_OWNER
        ? "mcp-developer"
        : "mcp-wallet";
      res.locals.credentialId = `token:${record.id}`;
      res.locals.dailyLimit = record.daily_limit;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireWalletAddress(res: Response<unknown, AuthenticatedLocals>): string {
  if (!res.locals.walletAddress) {
    throw new ConfigurationError("Authenticated wallet context is unavailable.");
  }

  return res.locals.walletAddress;
}

export function parseTokenId(rawId: string): number {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("Token id must be a positive integer.");
  }

  return id;
}

export function assertTokenRevoked(result: boolean): void {
  if (!result) {
    throw new NotFoundError("Token was not found for this wallet.");
  }
}
