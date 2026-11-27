// Cloud Functions deploy only the functions/ folder, so copy the shared core
// (shared/, server/, worker/src/) into functions/lib/ before deploying or
// starting the Functions emulator. Run from the repository root or functions/.
import { cpSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lib = resolve(root, 'functions/lib');
if (existsSync(lib)) rmSync(lib, { recursive: true });
cpSync(resolve(root, 'shared'), resolve(lib, 'shared'), { recursive: true });
cpSync(resolve(root, 'server'), resolve(lib, 'server'), { recursive: true });
cpSync(resolve(root, 'worker/src'), resolve(lib, 'worker/src'), { recursive: true });
console.log('Copied shared/, server/, worker/src/ into functions/lib/');
