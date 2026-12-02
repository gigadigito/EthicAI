import type { Express, Request, Response } from "express";
import { z } from "zod";

import { walletRef, type Auditor } from "../audit/audit.js";
import { generateSessionToken, hashToken } from "../auth/tokenAuth.js";
import {
  SESSION_TTL_MS,
  createWalletChallenge,
  normalizeWalletAddress,
  verifyWalletSignature
} from "../auth/walletAuth.js";
import type { AppConfig } from "../config.js";
import type { DatabaseStore } from "../db/database.js";
import { getStatusCode, UnauthorizedError } from "../utils/errors.js";

const challengeSchema = z.object({
  walletAddress: z.string().min(32).max(64)
});

const verifySchema = z.object({
  walletAddress: z.string().min(32).max(64),
  message: z.string().min(1).max(4096),
  signature: z.string().min(1).max(512)
});

export function registerAuthRoutes(
  app: Express,
  dependencies: {
    config: AppConfig;
    store: DatabaseStore;
    auditor?: Auditor;
    now?: () => Date;
  }
): void {
  const { config, store, auditor } = dependencies;
  const now = dependencies.now ?? (() => new Date());

  const recordWalletFailure = (res: Response, error: unknown): void => {
    auditor?.record({
      ts: now().toISOString(),
      requestId: String(res.locals.requestId ?? "unknown"),
      event: "wallet_auth_failed",
      httpMethod: "POST",
      endpoint: "/auth",
      authKind: "none",
      credentialId: "anonymous",
      httpStatus: getStatusCode(error),
      mcpResult: "error",
      errorCode: error instanceof Error ? error.name : "unknown"
    });
  };

  app.post("/auth/challenge", (req: Request, res: Response, next) => {
    try {
      const payload = challengeSchema.parse(req.body);
      const walletAddress = normalizeWalletAddress(payload.walletAddress);
      const challenge = createWalletChallenge(config, walletAddress);

      store.purgeExpiredRecords(new Date().toISOString());
      store.createChallenge({
        walletAddress,
        nonce: challenge.nonce,
        message: challenge.message,
        createdAt: challenge.createdAt,
        expiresAt: challenge.expiresAt
      });

      res.json({
        message: challenge.message,
        nonce: challenge.nonce,
        expiresAt: challenge.expiresAt
      });
    } catch (error) {
      recordWalletFailure(res, error);
      next(error);
    }
  });

  app.post("/auth/verify", (req: Request, res: Response, next) => {
    try {
      const payload = verifySchema.parse(req.body);
      const walletAddress = normalizeWalletAddress(payload.walletAddress);
      const nowIso = new Date().toISOString();
      const challenge = store.findValidChallenge(walletAddress, payload.message, nowIso);

      if (!challenge) {
        throw new UnauthorizedError("Challenge is invalid, used, or expired.");
      }

      verifyWalletSignature({
        walletAddress,
        message: payload.message,
        signature: payload.signature
      });

      const createdAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      const sessionToken = generateSessionToken();

      store.markChallengeUsed(challenge.id, createdAt);
      store.createSession({
        walletAddress,
        sessionTokenHash: hashToken(sessionToken),
        createdAt,
        expiresAt
      });

      auditor?.record({
        ts: now().toISOString(),
        requestId: String(res.locals.requestId ?? "unknown"),
        event: "wallet_auth_succeeded",
        httpMethod: "POST",
        endpoint: "/auth/verify",
        authKind: "session",
        credentialId: walletRef(walletAddress),
        httpStatus: 200,
        mcpResult: "ok"
      });

      res.json({
        sessionToken
      });
    } catch (error) {
      recordWalletFailure(res, error);
      next(error);
    }
  });
}
