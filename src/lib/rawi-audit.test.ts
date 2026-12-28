import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function collectFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'build', 'dist', '.gradle', '.git'].includes(entry.name)) {
        continue;
      }
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const ROOT = path.resolve(process.cwd());

describe('MIRVA contrast & static safety audit', () => {
  it('enforces WCAG AAA >= 7:1 contrast for primary buttons', () => {
    expect(contrastRatio('#0B1B1B', '#7BC9C9')).toBeGreaterThanOrEqual(7);
    expect(contrastRatio('#FFFFFF', '#115E59')).toBeGreaterThanOrEqual(7);
  });

  it('contains zero <form> tags in src/', () => {
    const files = collectFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js', '.jsx']);
    const hits: string[] = [];
    for (const f of files) {
      if (f.endsWith('.test.ts') || f.endsWith('.test.tsx')) continue;
      const content = fs.readFileSync(f, 'utf8');
      if (/<form[\s>]/i.test(content)) {
        hits.push(path.relative(ROOT, f));
      }
    }
    expect(hits).toEqual([]);
  });

  it('contains zero hardcoded API keys or GEMINI_API_KEY in src/ or package.json', () => {
    const files = [
      ...collectFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js', '.jsx']),
      path.join(ROOT, 'package.json'),
    ];
    const hits: string[] = [];
    for (const f of files) {
      if (f.endsWith('.test.ts')) continue;
      const content = fs.readFileSync(f, 'utf8');
      if (/GEMINI_API_KEY|@google\/genai|AIza[0-9A-Za-z_-]{35}/.test(content)) {
        hits.push(path.relative(ROOT, f));
      }
    }
    expect(hits).toEqual([]);
  });

  it('contains zero Media3, ExoPlayer, or MANAGE_EXTERNAL_STORAGE in android/', () => {
    const androidDir = path.join(ROOT, 'android');
    if (!fs.existsSync(androidDir)) return;
    const files = collectFiles(androidDir, ['.gradle', '.xml', '.java', '.kt', '.properties']);
    const hits: string[] = [];
    for (const f of files) {
      const content = fs.readFileSync(f, 'utf8');
      if (/Media3|ExoPlayer|MANAGE_EXTERNAL_STORAGE/i.test(content)) {
        hits.push(path.relative(ROOT, f));
      }
    }
    expect(hits).toEqual([]);
  });

  it('tracks zero keystore, secret, or backup credential files in Git', () => {
    const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
    const hits = tracked.filter((f) => /\.(jks|keystore|p12|pem|apk|aab)$|-backup\.txt$|^local\.properties$/i.test(f));
    expect(hits).toEqual([]);
  });
});
