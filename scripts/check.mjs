#!/usr/bin/env node
// Checks the Markdown in this repository. No dependencies: `npm test`.
//
// 1. Every relative link [text](path) or [text](path#anchor) points to a file
//    that exists, and the #anchor matches a heading in that file
//    (GitHub-style heading slugs).
// 2. Every <details> has a matching </details>, they are not nested, and each
//    one contains a <summary>.
// Fenced code blocks and inline code are ignored for both checks.
// 3. In chapters, every numbered question (### 1. ...) has exactly one answer.
// It also prints how many questions each chapter contains.

import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const IGNORED_DIRS = new Set(['node_modules', '.git']);

async function findMarkdown(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) out.push(...(await findMarkdown(join(dir, entry.name))));
    } else if (entry.name.toLowerCase().endsWith('.md')) {
      out.push(join(dir, entry.name));
    }
  }
  return out.sort();
}

/** Replaces fenced code blocks and inline code with blanks, keeping line numbers. */
function stripCode(markdown) {
  const lines = markdown.split('\n');
  let fence = null;
  const kept = lines.map((line) => {
    const marker = line.match(/^\s*(```+|~~~+)/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      return '';
    }
    if (marker) {
      fence = marker[1];
      return '';
    }
    return line.replace(/(`+)[\s\S]*?\1/g, '');
  });
  return { text: kept.join('\n'), unclosedFence: fence !== null };
}

/** GitHub-style heading slug. */
function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

function headingSlugs(markdown) {
  const slugs = new Set();
  const seen = new Map();
  const lines = markdown.split('\n');
  let fence = null;
  for (const line of lines) {
    const marker = line.match(/^\s*(```+|~~~+)/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (marker) {
      fence = marker[1];
      continue;
    }
    const match = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    // Inline code keeps its text in the slug; links keep their label.
    const text = match[1].replace(/`([^`]*)`/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    const base = slugify(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  }
  return slugs;
}

const files = await findMarkdown(root);
const sources = new Map();
for (const file of files) sources.set(file, (await readFile(file, 'utf8')).replace(/\r\n/g, '\n'));

const slugCache = new Map();
async function slugsFor(file) {
  if (!slugCache.has(file)) {
    const source = sources.get(file) ?? (await readFile(file, 'utf8'));
    slugCache.set(file, headingSlugs(source));
  }
  return slugCache.get(file);
}

const problems = [];
let linkCount = 0;
let detailsCount = 0;
const questionCounts = [];

for (const file of files) {
  const rel = relative(root, file).replaceAll('\\', '/');
  const source = sources.get(file);
  const { text, unclosedFence } = stripCode(source);
  if (unclosedFence) problems.push(`${rel}: a fenced code block is never closed`);

  // 1. Relative links
  const linkRe = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    for (const match of lines[i].matchAll(linkRe)) {
      const target = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue; // http:, mailto:, ...
      linkCount += 1;
      const [pathPart, anchor] = target.split('#');
      const targetFile = pathPart ? resolve(dirname(file), decodeURIComponent(pathPart)) : file;
      const info = await stat(targetFile).catch(() => null);
      if (!info) {
        problems.push(`${rel}:${i + 1}: broken link "${target}" (file not found)`);
        continue;
      }
      if (anchor !== undefined && info.isFile() && targetFile.toLowerCase().endsWith('.md')) {
        const slugs = await slugsFor(targetFile);
        if (!slugs.has(decodeURIComponent(anchor).toLowerCase())) {
          problems.push(`${rel}:${i + 1}: broken anchor "#${anchor}" in "${target}"`);
        }
      }
    }
  }

  // 2. <details> balance
  const tagRe = /<(\/?)(details|summary)\b[^>]*>/gi;
  let open = null;
  let sawSummary = false;
  for (let i = 0; i < lines.length; i += 1) {
    for (const match of lines[i].matchAll(tagRe)) {
      const closing = match[1] === '/';
      const tag = match[2].toLowerCase();
      if (tag === 'details' && !closing) {
        if (open) problems.push(`${rel}:${i + 1}: <details> opened before the one on line ${open} was closed`);
        open = i + 1;
        sawSummary = false;
        detailsCount += 1;
      } else if (tag === 'details' && closing) {
        if (!open) problems.push(`${rel}:${i + 1}: </details> without an opening <details>`);
        else if (!sawSummary) problems.push(`${rel}:${open}: <details> has no <summary>`);
        open = null;
      } else if (tag === 'summary' && !closing) {
        if (!open) problems.push(`${rel}:${i + 1}: <summary> outside <details>`);
        sawSummary = true;
      }
    }
  }
  if (open) problems.push(`${rel}:${open}: <details> is never closed`);

  const questions = source.split('\n').filter((line) => /^###\s+\d+\.\s/.test(line)).length;
  if (questions) questionCounts.push([rel, questions]);
  const answers = (text.match(/<details\b/gi) || []).length;
  if (questions && answers !== questions) {
    problems.push(`${rel}: ${questions} numbered questions but ${answers} <details> answers`);
  }
}

console.log('Questions per chapter:');
for (const [rel, count] of questionCounts) console.log(`  ${String(count).padStart(3)}  ${rel}`);
const total = questionCounts.reduce((sum, [, count]) => sum + count, 0);
console.log(`  ${String(total).padStart(3)}  total\n`);

console.log(`Checked ${files.length} Markdown files, ${linkCount} relative links, ${detailsCount} <details> blocks.`);
if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exit(1);
}
console.log('All links resolve and every <details> is balanced.');
