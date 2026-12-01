import 'reflect-metadata';
import { createApp } from './bootstrap.js';
import { AppConfig } from './shared/infra/config/AppConfig.js';

const app = await createApp();
await app.listen({ port: app.get(AppConfig).port, host: '0.0.0.0' });
