#!/usr/bin/env node
// Reads a JSON array of {id, config} and prints the site BOM for each case.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { buildBom } = require(path.join(here, '../../web/OptiBoxM/bom.js'));
const db = require(path.join(here, '../../web/OptiBoxM/data.json'));
const cases = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

const sections = ['base', 'mounting', 'plinth', 'accessories', 'sectioning', 'added'];
const output = cases.map(({ id, config }) => {
  const result = buildBom(config, db);
  const items = {};
  for (const section of sections) {
    for (const item of result.sections[section] || []) {
      items[item.art] = (items[item.art] || 0) + Number(item.qty || 0);
    }
  }
  return { id, items, errors: result.errors || [], warnings: result.warnings || [] };
});

process.stdout.write(JSON.stringify(output));
