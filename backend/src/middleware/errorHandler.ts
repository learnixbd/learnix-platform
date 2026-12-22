import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })),
    });
  }

  const message = err instanceof Error ? err.message : 'Internal server error';
  const status = (err as { status?: number })?.status || 500;
  if (status >= 500) {
    console.error('[Learnix API Error]', err);
  }
  return res.status(status).json({ error: message });
}
