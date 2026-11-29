import express from 'express';
import { fileURLToPath } from 'node:url';
import swaggerUi from 'swagger-ui-dist';

const swaggerFiles = fileURLToPath(new URL('./swagger/', import.meta.url));

export function mountSwagger(app) {
  app.get('/docs/api', (_, res) => res.sendFile('index.html', { root: swaggerFiles }));
  app.get('/docs/swagger-init.js', (_, res) => res.sendFile('init.js', { root: swaggerFiles }));
  app.get('/openapi.json', (_, res) => res.sendFile('openapi.json', { root: swaggerFiles }));
  app.use('/docs/swagger-assets', express.static(swaggerUi.getAbsoluteFSPath(), { index: false }));
}
