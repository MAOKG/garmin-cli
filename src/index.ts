#!/usr/bin/env node

console.log(
  JSON.stringify({
    ok: true,
    command: 'version',
    generatedAt: new Date().toISOString(),
    data: { version: '0.1.0' }
  })
);
