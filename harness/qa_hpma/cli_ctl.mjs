// Lightweight CLI client for session_daemon.mjs HTTP API (zero PowerShell JSON-escaping pain).
// Usage: node cli_ctl.mjs <endpoint> [jsonPayload | @file.json] [--port 5188]

import fs from 'node:fs';

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
let port = 5188;
if (portIdx >= 0) {
  port = Number(args[portIdx + 1]);
  args.splice(portIdx, 2);
}

const endpoint = args[0];
if (!endpoint) {
  console.error('Usage: node cli_ctl.mjs <endpoint> [jsonPayload|@file.json]');
  process.exit(2);
}

let payload = undefined;
if (args[1] === '-') {
  payload = fs.readFileSync(0, 'utf8');
} else if (args[1]) {
  if (args[1].startsWith('@')) {
    payload = fs.readFileSync(args[1].slice(1), 'utf8');
  } else {
    payload = args[1];
  }
}

const url = `http://127.0.0.1:${port}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;
const res = await fetch(url, {
  method: payload !== undefined ? 'POST' : (endpoint === 'health' || endpoint === 'state' ? 'GET' : 'POST'),
  headers: { 'Content-Type': 'application/json' },
  body: payload !== undefined ? payload : (endpoint === 'health' || endpoint === 'state' ? undefined : '{}'),
});
const text = await res.text();
console.log(text);
if (!res.ok) process.exit(1);
