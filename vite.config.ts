import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  // The dev server also serves project files outside the Worker router.
  plugins: [
    {
      name: 'private-development-files',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          let path: string;
          try {
            path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
          } catch {
            response.writeHead(400).end();
            return;
          }
          if (/(?:^|[\\/])(?:knowledge(?:[\\/]|$)|\.dev\.vars(?:[./]|$))/i.test(path)) {
            response.writeHead(404).end();
            return;
          }
          next();
        });
      },
    },
    cloudflare(),
  ],
});
