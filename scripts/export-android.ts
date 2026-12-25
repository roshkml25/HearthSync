import fs from 'node:fs';
import path from 'node:path';
import { ANDROID_CODEBASE } from '../src/data/androidCodebase';

const OUT_DIR = path.resolve(process.cwd(), 'HearthSync-Android');

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const file of ANDROID_CODEBASE) {
  const target = path.join(OUT_DIR, file.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, file.content, 'utf8');
}

console.log(`Exported ${ANDROID_CODEBASE.length} Android files into ${OUT_DIR}`);
