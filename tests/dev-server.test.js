import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { resolveStaticFile } from '../scripts/dev-server.mjs';

describe('dev server path resolution', () => {
  it('rejects traversal into sibling directories with the same root prefix', () => {
    const root = join(process.cwd(), 'tmp-static-root');
    const sibling = `${root}2`;
    mkdirSync(root, { recursive: true });
    mkdirSync(sibling, { recursive: true });
    writeFileSync(join(root, 'index.html'), '<h1>ok</h1>');
    writeFileSync(join(sibling, 'secret.txt'), 'nope');

    try {
      assert.equal(resolveStaticFile(root, '/index.html'), join(root, 'index.html'));
      assert.equal(resolveStaticFile(root, '/../tmp-static-root2/secret.txt'), null);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(sibling, { recursive: true, force: true });
    }
  });
});
