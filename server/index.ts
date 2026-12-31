import { parseArgs } from 'node:util';
import { createApp } from './app';

const { values } = parseArgs({ options: { port: { type: 'string' }, host: { type: 'string' }, serve: { type: 'string' } } });
const port = Number(values.port ?? process.env.PORT ?? 8787);
const host = values.host ?? process.env.HOST ?? '127.0.0.1';
const list = (v?: string) => v?.split(',').map(s => s.trim()).filter(Boolean);

const server = createApp({
  serve: values.serve,
  allowedOrigins: list(process.env.BOTARENA_ALLOWED_ORIGINS),
  allowedHosts: list(process.env.BOTARENA_ALLOWED_HOSTS),
  log: line => console.log(`${new Date().toISOString().slice(11, 23)} ${line}`),
});
server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try --port ${port + 1}.` : e); process.exit(1); });
server.listen(port, host, () => {
  console.log(`BotArena Local Webhook Proxy on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${values.serve ? '  (serving the app)' : ''}`);
  if (host !== '127.0.0.1' && host !== 'localhost') console.log('Warning: devices on your network can use this proxy to reach your local services.');
});
