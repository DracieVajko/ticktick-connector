#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The HTTP adapter is a separate entry point so the stdio server (and its
// OAuth login commands) keep working unchanged.
const server = fileURLToPath(new URL('../src/http-server.mjs', import.meta.url));
const child = spawn(process.execPath, [server, ...process.argv.slice(2)], { stdio: 'inherit' });
child.on('error', (error) => {
  process.stderr.write(`[ticktick-mcp-http] ${error.message}\n`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 0));
