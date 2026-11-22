#!/usr/bin/env node
import console from 'node:console';
import manifest from '../package.json' with { type: 'json' };

// Keep the common version query independent of the CLI and adapter modules.
if (process.argv.length === 3 && (process.argv[2] === '--version' || process.argv[2] === '-V')) {
  console.log(manifest.version);
} else {
  import('./cli.js').then(({ runCli }) => runCli(process.argv)).then((code) => {
    process.exitCode = code;
  });
}
