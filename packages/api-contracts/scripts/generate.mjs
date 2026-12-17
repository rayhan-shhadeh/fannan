import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const source = process.env.FANNAN_OPENAPI_URL ?? 'http://127.0.0.1:3000/api/v1/docs-json';
const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(root, 'src/generated.ts');
const response = await fetch(source);
if (!response.ok) throw new Error(`OpenAPI request failed: ${response.status} ${response.statusText}`);
const document = await response.json();
const result = astToString(await openapiTS(document, { alphabetize: true }));
await mkdir(resolve(root, 'src'), { recursive: true });
await writeFile(output, `/** Generated from ${source}. Do not edit. */\n${result}`, 'utf8');
await writeFile(resolve(root, 'openapi.snapshot.json'), `${JSON.stringify(document, null, 2)}\n`, 'utf8');
console.log(`Generated ${output} from ${source}`);
