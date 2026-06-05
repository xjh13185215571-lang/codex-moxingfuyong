export const STORAGE_KEY = 'engineering-memory-workspace-v2';

export function createDefaultWorkspace(assets = []) {
  return {
    version: 2,
    assets: [...assets],
    requests: [],
    jobs: [],
    packages: [],
    selectedRequestId: null,
    selectedJobId: null,
    filters: {
      jobStatus: 'all',
      assetQuery: ''
    }
  };
}

export function loadWorkspace(storage, fallbackAssets = []) {
  const fallback = createDefaultWorkspace(fallbackAssets);
  if (!storage) return fallback;

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    return normalizeWorkspace(JSON.parse(raw), fallbackAssets);
  } catch {
    return fallback;
  }
}

export function saveWorkspace(storage, workspace) {
  if (!storage) return;
  storage.setItem(STORAGE_KEY, JSON.stringify(normalizeWorkspace(workspace)));
}

export function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    }
  };
}

function normalizeWorkspace(value = {}, fallbackAssets = []) {
  return {
    version: 2,
    assets: Array.isArray(value.assets) ? value.assets : [...fallbackAssets],
    requests: Array.isArray(value.requests) ? value.requests : [],
    jobs: Array.isArray(value.jobs) ? value.jobs : [],
    packages: Array.isArray(value.packages) ? value.packages : [],
    selectedRequestId: value.selectedRequestId || null,
    selectedJobId: value.selectedJobId || null,
    filters: {
      jobStatus: value.filters?.jobStatus || 'all',
      assetQuery: value.filters?.assetQuery || ''
    }
  };
}
