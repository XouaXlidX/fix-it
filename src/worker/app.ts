
import { Hono } from 'hono';
import { ApiError, type Env } from './lib';
import { auth, requireSession, safeEqual } from './auth';
import { exportAll, restoreAll } from './backup';
import { shop } from './shop';
import { stock } from './stock';

type Options = {
  protect?: boolean;
};

export function buildApp(options: Options = {}) {
  const app = new Hono<{ Bindings: Env }>();
  const api = new Hono<{ Bindings: Env }>();

  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json({
        error: error.code,
        message: error.message,
      }, error.status);
    }

    return c.json({
      error: 'internal',
      message: 'Erreur interne du serveur',
    }, 500);
  });

  app.notFound((c) => c.json({
    error: 'not_found',
    message: 'Route introuvable',
  }, 404));

  if (options.protect) {
    api.use('*', async (c, next) => {
      const method = c.req.method;
      const origin = c.req.header('origin');

      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
        origin &&
        origin !== new URL(c.req.url).origin
      ) {
        throw new ApiError(403, 'origin', 'Origine refusee');
      }

      await next();
    });

    api.get('/backup/nightly', async (c) => {
      const header = c.req.header('authorization') ?? '';
      const given = header.startsWith('Bearer ')
        ? header.slice(7)
        : '';

      if (
        !c.env.BACKUP_TOKEN ||
        !(await safeEqual(given, c.env.BACKUP_TOKEN))
      ) {
        throw new ApiError(403, 'token', 'Refuse');
      }

      return c.json(await exportAll(c.env));
    });

    api.route('/auth', auth);

    api.use('*', requireSession);

    api.get('/backup', async (c) => {
      return c.json(await exportAll(c.env));
    });

    api.post('/backup/restore', async (c) => {
      const input = await c.req.json();
      return c.json(await restoreAll(c.env, input));
    });
  }

  api.route('/', shop);
  api.route('/', stock);

  app.route('/api', api);

  return app;
}
