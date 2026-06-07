#!/usr/bin/env node

import { createCommand } from './cli/command.js';
import { createDefaultDeps } from './runtime/default-deps.js';

const deps = createDefaultDeps();
await createCommand({
  useCases: deps.useCases,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text)
}).parseAsync(process.argv);
