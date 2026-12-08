import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cacheControl, resolveFile } from './static.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kinoxd-static-'));
fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
fs.mkdirSync(path.join(root, 'assets'));
fs.writeFileSync(path.join(root, 'assets', 'app.js'), '');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('resolveFile', () => {
  it('serves existing files and index.html for /', () => {
    expect(resolveFile(root, '/assets/app.js')).toBe(path.join(root, 'assets', 'app.js'));
    expect(resolveFile(root, '/')).toBe(path.join(root, 'index.html'));
  });
  it('falls back to index.html for app routes but not for missing files', () => {
    expect(resolveFile(root, '/lobby?x=1')).toBe(path.join(root, 'index.html'));
    expect(resolveFile(root, '/missing.js')).toBeNull();
  });
  it('never leaves the root', () => {
    for (const url of ['/../package.json', '/%2e%2e/%2e%2e/etc/passwd', '/assets/../../x.js'])
      expect(resolveFile(root, url) ?? root).toMatch(new RegExp('^' + root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    expect(resolveFile(root, '/%zz')).toBeNull();
  });
});

describe('cacheControl', () => {
  it('caches hashed bundles forever and revalidates the page', () => {
    expect(cacheControl('/assets/index-abc.js')).toContain('immutable');
    expect(cacheControl('/uploads/x.gltf')).toContain('max-age=604800');
    expect(cacheControl('/')).toBe('no-cache');
  });
});
