import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

const demoEnv = loadEnv(
  'development',
  fileURLToPath(new URL('../..', import.meta.url)),
  ['PENDLUME_', 'NOTIFAI_'],
);
const api =
  demoEnv.PENDLUME_API_URL ??
  demoEnv.NOTIFAI_API_URL ??
  'http://127.0.0.1:3000';
function demoServer() {
  return {
    name: 'pendlume-demo-server',
    configureServer(server: import('vite').ViteDevServer) {
      server.middlewares.use(async (request, response, next) => {
        if (request.url !== '/demo/token' && request.url !== '/demo/notify')
          return next();
        const key =
          demoEnv.PENDLUME_SERVER_API_KEY ?? demoEnv.NOTIFAI_SERVER_API_KEY;
        const userId =
          demoEnv.PENDLUME_DEMO_USER_ID ?? demoEnv.NOTIFAI_DEMO_USER_ID;
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Cache-Control', 'no-store');
        if (!key || !userId) {
          response.statusCode = 503;
          response.end(
            JSON.stringify({
              error:
                'Set PENDLUME_SERVER_API_KEY and PENDLUME_DEMO_USER_ID in the root .env',
            }),
          );
          return;
        }
        if (
          (request.url === '/demo/token' && request.method !== 'GET') ||
          (request.url === '/demo/notify' && request.method !== 'POST')
        ) {
          response.statusCode = 405;
          response.end('{}');
          return;
        }
        const origin = request.headers.origin;
        if (origin && origin !== 'http://127.0.0.1:5173') {
          response.statusCode = 403;
          response.end('{}');
          return;
        }
        try {
          const target =
            request.url === '/demo/token'
              ? '/v1/auth/user-token'
              : '/v1/notifications';
          const body =
            request.url === '/demo/token'
              ? { userId }
              : {
                  externalUserId:
                    demoEnv.PENDLUME_DEMO_EXTERNAL_ID ??
                    demoEnv.NOTIFAI_DEMO_EXTERNAL_ID,
                  title: 'Demo notification',
                  body:
                    'Created from the demo app at ' +
                    new Date().toLocaleTimeString(),
                  category: 'demo',
                };
          if (request.url === '/demo/notify' && !body.externalUserId) {
            response.statusCode = 503;
            response.end(
              JSON.stringify({ error: 'Set PENDLUME_DEMO_EXTERNAL_ID' }),
            );
            return;
          }
          const result = await fetch(api + target, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${key}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
          });
          response.statusCode = result.status;
          response.end(await result.text());
        } catch {
          response.statusCode = 502;
          response.end(JSON.stringify({ error: 'Pendlume API unavailable' }));
        }
      });
    },
  };
}
export default defineConfig({
  build: {
    rollupOptions: { input: { demo: 'index.html', console: 'console.html' } },
  },
  plugins: [demoServer()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/v1': api, '/console/': api },
  },
});
