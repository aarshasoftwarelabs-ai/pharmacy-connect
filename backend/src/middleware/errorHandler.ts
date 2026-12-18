import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';

export interface ApiError extends Error {
  statusCode?: number;
}

export const errorHandler = (
  err: ApiError & { code?: string },
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  let statusCode = err.statusCode || 500;
  let clientMessage = err.message || 'Something went wrong';

  if (!err.statusCode && err.code) {
    if (err.code === '23503') {
      statusCode = 409;
      clientMessage = 'This record is linked to existing transactions and cannot be deleted directly.';
    } else if (err.code === '23505') {
      statusCode = 409;
      clientMessage = 'A record with these details already exists.';
    } else if (err.code === '22P02') {
      statusCode = 400;
      clientMessage = 'Invalid request parameter format.';
    }
  }

  const safeMessage =
    statusCode >= 500 && env.NODE_ENV !== 'development'
      ? 'Internal server error'
      : clientMessage;

  const response: any = {
    success: false,
    message: safeMessage,
  };

  // Include stack trace only in development
  if (env.NODE_ENV === 'development') {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};
