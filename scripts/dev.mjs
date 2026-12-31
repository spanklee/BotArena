// Starts the Local Webhook Proxy and Vite together.
import { spawn } from 'node:child_process';
const bin = n => `node_modules/.bin/${n}${process.platform === 'win32' ? '.cmd' : ''}`;
const shell = process.platform === 'win32';
const kids = [spawn(bin('tsx'), ['watch', 'server/index.ts'], { stdio: 'inherit', shell }), spawn(bin('vite'), process.argv.slice(2), { stdio: 'inherit', shell })];
let stopping = false;
const stop = code => { if (stopping) return; stopping = true; for (const k of kids) k.kill(); process.exitCode = code ?? 0; };
for (const k of kids) k.on('exit', stop);
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
