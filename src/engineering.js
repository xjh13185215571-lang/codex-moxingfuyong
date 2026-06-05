const REQUIRED_OUTPUTS = ['PDF', 'DWG', 'DXF', 'STEP', '采购BOM', '生产BOM', '装箱BOM'];
const PACKAGE_FOLDERS = ['01-models', '02-drawings', '03-bom', '04-process', '05-quality', '06-exports', '07-logs'];
const JOB_STEPS_BY_SELECTION = {
  reuse: ['copy_template', 'engineer_adjustment', 'export_drawings', 'extract_bom', 'archive_package'],
  manual_review: ['engineering_review', 'copy_template', 'engineer_adjustment', 'export_drawings', 'extract_bom', 'archive_package'],
  new_model: ['new_model_shell', 'engineer_modeling', 'export_drawings', 'extract_bom', 'archive_package']
};
const JOB_TRANSITIONS = {
  queued: ['running', 'failed'],
  running: ['engineer_review', 'failed'],
  engineer_review: ['completed', 'failed'],
  completed: [],
  failed: ['queued']
};

export function createEngineeringRequest(input) {
  const quantity = toPositiveNumber(input.quantity, 'quantity');
  const dimensions = validateDimensions(input.dimensions);
  const requestCode = `ER-${stableHash([
    input.customerName,
    input.productModel,
    input.material,
    quantity,
    formatDimensions(dimensions)
  ].join('|'))}`;

  return {
    id: `request-${requestCode.toLowerCase()}`,
    requestCode,
    customerName: normalizeText(input.customerName),
    productModel: normalizeText(input.productModel),
    quantity,
    material: normalizeText(input.material),
    dimensions,
    specialRequirements: normalizeText(input.specialRequirements),
    requiredOutputs: [...REQUIRED_OUTPUTS],
    status: 'draft',
    createdAt: new Date().toISOString()
  };
}

export function findModelMatches(request, assets) {
  return assets
    .map((asset) => {
      const score = scoreAssetMatch(request, asset);
      return {
        asset,
        score,
        decision: score >= 80 ? 'recommend_reuse' : score >= 8 ? 'manual_review' : 'new_model_likely',
        reasons: buildMatchReasons(request, asset)
      };
    })
    .sort((a, b) => b.score - a.score || b.asset.reuseCount - a.asset.reuseCount);
}

export function createJobFromSelection(request, asset, selectionType) {
  const steps = JOB_STEPS_BY_SELECTION[selectionType];
  if (!steps) {
    throw new Error(`unsupported selection type: ${selectionType}`);
  }

  return {
    id: `job-${stableHash(`${request.requestCode}|${asset.id}|${selectionType}`)}`,
    requestId: request.id,
    requestCode: request.requestCode,
    sourceAssetId: asset.id,
    selectionType,
    workerType: 'inventor_automation',
    status: 'queued',
    steps: [...steps],
    outputs: [...request.requiredOutputs],
    logs: [
      {
        level: 'info',
        message: `工程师已选择${selectionType === 'reuse' ? '复用历史模型' : '复制为新项目'}：${asset.projectCode}`
      }
    ],
    createdAt: new Date().toISOString()
  };
}

export function createJobFromMatch(request, match) {
  return createJobFromSelection(request, match.asset, selectionTypeForDecision(match.decision));
}

export function selectionTypeForDecision(decision) {
  return {
    recommend_reuse: 'reuse',
    manual_review: 'manual_review',
    new_model_likely: 'new_model'
  }[decision] || 'manual_review';
}

export function buildEngineeringPackage(request, asset, job) {
  const bom = splitBom(asset.bomItems || []);

  return {
    id: `pkg-${stableHash(`${request.requestCode}|${asset.id}|${job.id}`)}`,
    requestId: request.id,
    jobId: job.id,
    packageCode: `${request.requestCode}-${asset.projectCode}`,
    status: 'ready_for_worker',
    previewPolicy: 'metadata_and_download_only',
    folders: [...PACKAGE_FOLDERS],
    inheritedFiles: asset.files || [],
    exportTargets: ['.pdf', '.dwg', '.dxf', '.step'],
    bom,
    archivePath: `/engineering-packages/${request.requestCode}/${asset.projectCode}`,
    versionNote: 'Inventor 原生文件由 Windows Worker 处理，Web 端只做元数据、下载和任务状态。'
  };
}

export function transitionJobStatus(job, nextStatus, message = '') {
  const allowed = JOB_TRANSITIONS[job.status] || [];
  if (!allowed.includes(nextStatus)) {
    throw new Error(`cannot transition job from ${job.status} to ${nextStatus}`);
  }

  return {
    ...job,
    status: nextStatus,
    logs: [
      ...(job.logs || []),
      {
        level: nextStatus === 'failed' ? 'error' : 'info',
        message: message || `任务状态更新为 ${nextStatus}`,
        createdAt: new Date().toISOString()
      }
    ],
    updatedAt: new Date().toISOString(),
    finishedAt: ['completed', 'failed'].includes(nextStatus) ? new Date().toISOString() : job.finishedAt
  };
}

export function createAssetFromPackage(request, engineeringPackage, sourceAsset = {}, tags = []) {
  const flattenedBom = [
    ...(engineeringPackage.bom?.purchase || []),
    ...(engineeringPackage.bom?.production || []),
    ...(engineeringPackage.bom?.packing || [])
  ];

  return {
    id: `asset-${stableHash(`${engineeringPackage.id}|${Date.now()}`)}`,
    projectCode: `${engineeringPackage.packageCode}-DEP`,
    productModel: request.productModel,
    material: request.material,
    dimensions: { ...request.dimensions },
    tags: unique([
      ...(sourceAsset.tags || []),
      ...tags,
      request.productModel,
      request.material
    ].map(normalizeText).filter(Boolean)),
    files: engineeringPackage.inheritedFiles || [],
    bomItems: flattenedBom,
    reuseCount: 0,
    sourcePackageId: engineeringPackage.id,
    updatedAt: new Date().toISOString().slice(0, 10)
  };
}

function scoreAssetMatch(request, asset) {
  let score = 0;

  if (sameText(request.productModel, asset.productModel)) score += 35;
  else if (containsAny(request.productModel, asset.tags)) score += 12;

  if (sameText(request.material, asset.material)) score += 20;

  score += dimensionScore(request.dimensions, asset.dimensions);
  score += tagScore(request, asset);
  if (score > 0) {
    score += Math.min(asset.reuseCount || 0, 10);
  }

  return Math.min(100, Math.round(score));
}

function dimensionScore(requestDimensions, assetDimensions) {
  const fields = ['width', 'depth', 'height'];
  const perField = fields.map((field) => {
    const requested = Number(requestDimensions?.[field] || 0);
    const existing = Number(assetDimensions?.[field] || 0);
    if (!requested || !existing) return 0;
    const deltaRatio = Math.abs(requested - existing) / requested;
    if (deltaRatio <= 0.02) return 10;
    if (deltaRatio <= 0.08) return 6;
    if (deltaRatio <= 0.15) return 3;
    return 0;
  });

  return perField.reduce((sum, value) => sum + value, 0);
}

function tagScore(request, asset) {
  const haystack = [
    request.productModel,
    request.material,
    request.specialRequirements
  ].join(' ');
  const matches = (asset.tags || []).filter((tag) => haystack.includes(tag));
  return Math.min(matches.length * 3, 5);
}

function buildMatchReasons(request, asset) {
  const reasons = [];
  if (sameText(request.productModel, asset.productModel)) reasons.push('产品型号一致');
  if (sameText(request.material, asset.material)) reasons.push('材料一致');
  if (dimensionScore(request.dimensions, asset.dimensions) >= 24) reasons.push('尺寸差异小');
  if ((asset.reuseCount || 0) > 0) reasons.push(`历史复用 ${asset.reuseCount} 次`);
  return reasons.length ? reasons : ['需要工程师人工判断'];
}

function splitBom(items) {
  return {
    purchase: items.filter((item) => item.type === 'purchase'),
    production: items.filter((item) => item.type === 'production'),
    packing: items.filter((item) => item.type === 'packing')
  };
}

function normalizeDimensions(dimensions = {}) {
  return {
    width: Number(dimensions.width || 0),
    depth: Number(dimensions.depth || 0),
    height: Number(dimensions.height || 0)
  };
}

function validateDimensions(dimensions = {}) {
  return {
    width: toPositiveNumber(dimensions.width, 'width'),
    depth: toPositiveNumber(dimensions.depth, 'depth'),
    height: toPositiveNumber(dimensions.height, 'height')
  };
}

function toPositiveNumber(value, fieldName) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new RangeError(`${fieldName} must be a positive number`);
  }
  return number;
}

function formatDimensions(dimensions = {}) {
  const normalized = normalizeDimensions(dimensions);
  return `${normalized.width}x${normalized.depth}x${normalized.height}`;
}

function normalizeText(value) {
  return String(value || '').trim();
}

function sameText(a, b) {
  return normalizeText(a).toLowerCase() === normalizeText(b).toLowerCase();
}

function containsAny(value, options = []) {
  return options.some((option) => normalizeText(value).includes(normalizeText(option)));
}

function unique(values) {
  return [...new Set(values)];
}

function stableHash(value) {
  let hash = 0;
  for (const char of String(value)) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36).toUpperCase().padStart(6, '0').slice(0, 8);
}
