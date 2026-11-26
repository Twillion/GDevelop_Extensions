// Static sanity check on the assembled GLSL in GraphicBlack3D.runtime.js:
// balanced delimiters, zero string-assembly leaks, no undeclared u*/t* uniforms,
// and no declared uniform left unread by the shader body.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let src = fs.readFileSync(path.join(here, 'GraphicBlack3D.runtime.js'), 'utf8');

src = src.replace(
  'gdjs.__graphicBlack3D = {',
  'gdjs.__shaders = { vert: commonVertexShader, gb: graphicBlackFragmentShader };\ngdjs.__graphicBlack3D = {'
);

globalThis.gdjs = { registerRuntimeSceneUnloadedCallback() {} };
new Function(src)();

const countWord = (haystack, word) => {
  let n = 0;
  for (const tok of haystack.split(/[^A-Za-z0-9_]+/)) if (tok === word) n++;
  return n;
};

let failures = 0;
for (const [name, glsl] of Object.entries(gdjs.__shaders)) {
  const problems = [];

  const open = (glsl.match(/\{/g) || []).length;
  const close = (glsl.match(/\}/g) || []).length;
  const lp = (glsl.match(/\(/g) || []).length;
  const rp = (glsl.match(/\)/g) || []).length;
  if (open !== close) problems.push(`braces ${open}/${close}`);
  if (lp !== rp) problems.push(`parens ${lp}/${rp}`);
  if (glsl.includes('undefined') || glsl.includes('[object')) {
    problems.push('string assembly leaked a JS value');
  }

  const declared = [...glsl.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]);
  const declaredSet = new Set(declared);

  const used = new Set([...glsl.matchAll(/\b([ut][A-Z]\w*)\b/g)].map((m) => m[1]));
  const undeclared = [...used].filter((u) => !declaredSet.has(u));
  if (undeclared.length) problems.push('undeclared: ' + undeclared.join(', '));

  const code = glsl.replace(/\/\/[^\n]*/g, '');
  const dead = declared.filter((u) => countWord(code, u) <= 1);
  if (dead.length) problems.push('declared but never read: ' + dead.join(', '));

  if (problems.length) {
    failures++;
    console.error(`  ${name}: ${problems.join('; ')}`);
  } else {
    console.log(`  ${name.padEnd(6)} ${String(glsl.split('\n').length).padStart(4)} lines, ${declared.length} uniforms, all read`);
  }
}

if (failures) {
  console.error(`\n${failures} shader(s) failed static checks.\n`);
  process.exit(1);
}
console.log('\nAll shaders pass static checks.');
