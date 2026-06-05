import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createDefaultWorkspace,
  createMemoryStorage,
  loadWorkspace,
  saveWorkspace
} from '../src/storage.js';

describe('workspace persistence', () => {
  it('saves and loads requests, assets, jobs, and packages from storage', () => {
    const storage = createMemoryStorage();
    const workspace = createDefaultWorkspace([{ id: 'asset-1', productModel: '轿厢' }]);
    workspace.requests.push({ id: 'request-1' });
    workspace.jobs.push({ id: 'job-1', status: 'queued' });
    workspace.packages.push({ id: 'package-1' });

    saveWorkspace(storage, workspace);
    const loaded = loadWorkspace(storage);

    assert.equal(loaded.assets.length, 1);
    assert.equal(loaded.requests[0].id, 'request-1');
    assert.equal(loaded.jobs[0].status, 'queued');
    assert.equal(loaded.packages[0].id, 'package-1');
  });

  it('falls back to a clean workspace when stored JSON is corrupted', () => {
    const storage = createMemoryStorage();
    storage.setItem('engineering-memory-workspace-v2', '{broken');

    const loaded = loadWorkspace(storage);

    assert.deepEqual(loaded.requests, []);
    assert.deepEqual(loaded.jobs, []);
    assert.deepEqual(loaded.packages, []);
  });
});
