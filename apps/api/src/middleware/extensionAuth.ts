import type { RequestHandler } from 'express';
import { extensionUser } from '../db/extensionConnections.js';
import { requireAuth } from './auth.js';
import { AppError } from './error.js';

export const requireAutofillAuth: RequestHandler = async (req, res, next) => {
  const authorization = req.get('authorization');
  if (!authorization) return requireAuth(req, res, next);
  const token = /^Bearer (\S+)$/i.exec(authorization)?.[1];
  try {
    const userId = token ? await extensionUser(token) : null;
    if (!userId)
      return next(
        new AppError(
          401,
          'invalid_connection',
          'The extension connection expired or was revoked. Reconnect from Roleground.',
        ),
      );
    req.userId = userId;
    next();
  } catch (error) {
    next(error);
  }
};
