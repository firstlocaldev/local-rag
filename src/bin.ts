#!/usr/bin/env node
import { main } from './cli';

process.exitCode = await main(process.argv.slice(2), process.env, {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
