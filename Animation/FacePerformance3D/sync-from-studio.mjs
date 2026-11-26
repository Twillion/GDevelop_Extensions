/** Copy the Studio's canonical extension and generated MPFB library into this catalog. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
if (!process.argv[2]) throw new Error('Usage: node sync-from-studio.mjs "path/to/Face Performance Studio"');
const source = path.resolve(process.argv[2], 'gdevelop');
const extension = JSON.parse(await fs.readFile(path.join(source,'FacePerformance3D.json'),'utf8'));
const library = JSON.parse(await fs.readFile(path.join(source,'mpfb-emotions.json'),'utf8'));
if (extension.name !== 'FacePerformance3D' || library.format !== 'FacePerformance3D.Emotions')
  throw new Error('Expected FacePerformance3D and its MPFB emotion library');
const functions = extension.eventsBasedBehaviors.flatMap(b => b.eventsFunctions);
for (const f of functions) for (const event of f.events || []) if (event.inlineCode)
  new Function('runtimeScene','eventsFunctionContext',Array.isArray(event.inlineCode)?event.inlineCode.join('\n'):event.inlineCode);
for (const file of ['FacePerformance3D.json','mpfb-emotions.json'])
  await fs.copyFile(path.join(source,file),path.join(here,file));
console.log(`Synced FacePerformance3D ${extension.version}, ${Object.keys(library.emotions).length} MPFB expressions`);
