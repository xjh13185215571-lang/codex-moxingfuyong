import {
  buildEngineeringPackage,
  createAssetFromPackage,
  createEngineeringRequest,
  createJobFromMatch,
  findModelMatches,
  transitionJobStatus
} from './engineering.js';
import { modelAssets } from './sampleData.js';
import { loadWorkspace, saveWorkspace } from './storage.js';

const workspace = loadWorkspace(window.localStorage, modelAssets);
const state = {
  matches: [],
  selectedMatch: null
};

const form = document.querySelector('#request-form');
const assetForm = document.querySelector('#asset-form');
const matchList = document.querySelector('#match-list');
const requestSummary = document.querySelector('#request-summary');
const jobPanel = document.querySelector('#job-panel');
const packagePanel = document.querySelector('#package-panel');
const assetPanel = document.querySelector('#asset-panel');
const historyPanel = document.querySelector('#history-panel');
const confirmButton = document.querySelector('#confirm-selection');
const jobStatusFilter = document.querySelector('#job-status-filter');
const assetQuery = document.querySelector('#asset-query');

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const request = createEngineeringRequest({
    customerName: data.get('customerName'),
    productModel: data.get('productModel'),
    quantity: data.get('quantity'),
    material: data.get('material'),
    dimensions: {
      width: data.get('width'),
      depth: data.get('depth'),
      height: data.get('height')
    },
    specialRequirements: data.get('specialRequirements')
  });
  workspace.requests.unshift(request);
  workspace.selectedRequestId = request.id;
  workspace.selectedJobId = null;
  state.matches = findModelMatches(request, workspace.assets);
  state.selectedMatch = state.matches[0] || null;
  persistAndRender();
});

assetForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(assetForm);
  workspace.assets.unshift({
    id: `asset-${Date.now()}`,
    projectCode: String(data.get('projectCode') || '').trim(),
    productModel: String(data.get('assetProductModel') || '').trim(),
    material: String(data.get('assetMaterial') || '').trim(),
    dimensions: {
      width: Number(data.get('assetWidth')),
      depth: Number(data.get('assetDepth')),
      height: Number(data.get('assetHeight'))
    },
    tags: splitTags(data.get('assetTags')),
    files: splitTags(data.get('assetFiles')),
    bomItems: parseBomLines(data.get('assetBom')),
    reuseCount: 0,
    updatedAt: new Date().toISOString().slice(0, 10)
  });
  assetForm.reset();
  recomputeMatches();
  persistAndRender();
});

confirmButton.addEventListener('click', () => {
  const request = activeRequest();
  if (!request || !state.selectedMatch) return;

  const job = createJobFromMatch(request, state.selectedMatch);
  const engineeringPackage = buildEngineeringPackage(request, state.selectedMatch.asset, job);
  workspace.jobs.unshift(job);
  workspace.packages.unshift(engineeringPackage);
  workspace.selectedJobId = job.id;
  persistAndRender();
});

jobStatusFilter.addEventListener('change', () => {
  workspace.filters.jobStatus = jobStatusFilter.value;
  persistAndRender();
});

assetQuery.addEventListener('input', () => {
  workspace.filters.assetQuery = assetQuery.value;
  renderAssets();
});

function persistAndRender() {
  saveWorkspace(window.localStorage, workspace);
  render();
}

function render() {
  jobStatusFilter.value = workspace.filters.jobStatus;
  assetQuery.value = workspace.filters.assetQuery;
  renderRequestSummary();
  renderMatches();
  renderJob();
  renderPackage();
  renderAssets();
  renderHistory();
}

function renderRequestSummary() {
  clear(requestSummary);
  const request = activeRequest();
  if (!request) {
    requestSummary.appendChild(paragraph('提交订单参数后，这里会生成工程请求编号和输出目标。', 'muted'));
    return;
  }

  requestSummary.appendChild(summaryGrid([
    ['请求编号', request.requestCode],
    ['客户', request.customerName],
    ['产品型号', request.productModel],
    ['尺寸', `${request.dimensions.width} x ${request.dimensions.depth} x ${request.dimensions.height}`],
    ['输出', request.requiredOutputs.join(' / ')],
    ['历史请求', `${workspace.requests.length} 条`]
  ]));
}

function renderMatches() {
  clear(matchList);
  if (!activeRequest()) {
    matchList.appendChild(paragraph('等待订单参数。系统会按型号、材料、尺寸、标签和复用次数排序。', 'muted'));
    confirmButton.disabled = true;
    confirmButton.textContent = '确认复用并排队';
    return;
  }

  if (!state.matches.length) {
    recomputeMatches();
  }

  state.matches.forEach((match, index) => {
    const selected = state.selectedMatch?.asset.id === match.asset.id;
    const button = document.createElement('button');
    button.className = `match-row ${selected ? 'selected' : ''}`;
    button.dataset.index = String(index);
    button.type = 'button';

    const main = span('', 'match-main');
    const projectCode = document.createElement('strong');
    projectCode.textContent = match.asset.projectCode;
    main.append(
      projectCode,
      span(`${match.asset.productModel} · ${match.asset.material} · ${formatDimensions(match.asset.dimensions)}`),
      small(match.reasons.join('，'))
    );
    button.append(span(String(match.score), 'score'), main, span(labelDecision(match.decision), 'decision'));
    button.addEventListener('click', () => {
      state.selectedMatch = state.matches[Number(button.dataset.index)];
      render();
    });
    matchList.appendChild(button);
  });

  confirmButton.disabled = !state.selectedMatch;
  confirmButton.textContent = confirmLabel(state.selectedMatch?.decision);
}

function renderJob() {
  clear(jobPanel);
  const job = activeJob();
  if (!job) {
    jobPanel.appendChild(paragraph('工程师确认候选模型后，会生成 Inventor Worker 队列任务。', 'muted'));
    return;
  }

  jobPanel.appendChild(summaryGrid([
    ['任务编号', job.id],
    ['状态', labelStatus(job.status), 'status-pill'],
    ['Worker', job.workerType],
    ['任务类型', labelSelection(job.selectionType)],
    ['源模型', job.sourceAssetId]
  ], 'compact'));

  const actions = div('action-row');
  nextStatusOptions(job.status).forEach((status) => {
    const button = document.createElement('button');
    button.className = status === 'failed' ? 'danger-action' : 'small-action';
    button.type = 'button';
    button.textContent = labelStatusAction(status);
    button.addEventListener('click', () => advanceActiveJob(status));
    actions.appendChild(button);
  });
  if (actions.children.length) jobPanel.appendChild(actions);

  const list = document.createElement('ol');
  list.className = 'step-list';
  job.steps.forEach((step) => {
    const item = document.createElement('li');
    item.textContent = labelStep(step);
    list.appendChild(item);
  });
  jobPanel.appendChild(list);

  const logs = div('log-list');
  (job.logs || []).forEach((entry) => {
    const row = paragraph(entry.message, entry.level === 'error' ? 'log-error' : 'log-info');
    logs.appendChild(row);
  });
  jobPanel.appendChild(logs);
}

function renderPackage() {
  clear(packagePanel);
  const manifest = activePackage();
  if (!manifest) {
    packagePanel.appendChild(paragraph('生成任务后，这里会展示工程包目录、BOM 分类和 Inventor 文件处理策略。', 'muted'));
    return;
  }

  const head = div('package-head');
  const code = document.createElement('strong');
  code.textContent = manifest.packageCode;
  head.append(code, span(manifest.status));

  const folders = div('folder-grid');
  manifest.folders.forEach((folder) => folders.appendChild(span(folder)));

  const bomColumns = div('bom-columns');
  bomColumns.append(
    renderBomColumn('采购BOM', manifest.bom.purchase),
    renderBomColumn('生产BOM', manifest.bom.production),
    renderBomColumn('装箱BOM', manifest.bom.packing)
  );

  packagePanel.append(head, folders, bomColumns, paragraph(manifest.versionNote, 'notice'));

  const job = workspace.jobs.find((item) => item.id === manifest.jobId);
  const alreadyDeposited = workspace.assets.some((asset) => asset.sourcePackageId === manifest.id);
  if (job?.status === 'completed' && !alreadyDeposited) {
    const deposit = document.createElement('button');
    deposit.className = 'secondary-action';
    deposit.type = 'button';
    deposit.textContent = '沉淀为新模型资产';
    deposit.addEventListener('click', () => depositActivePackage());
    packagePanel.appendChild(deposit);
  }
}

function renderAssets() {
  clear(assetPanel);
  const query = workspace.filters.assetQuery.trim().toLowerCase();
  const assets = workspace.assets.filter((asset) => {
    if (!query) return true;
    return [
      asset.projectCode,
      asset.productModel,
      asset.material,
      ...(asset.tags || [])
    ].join(' ').toLowerCase().includes(query);
  });

  if (!assets.length) {
    assetPanel.appendChild(paragraph('没有匹配资产。可以在左侧新增历史模型。', 'muted'));
    return;
  }

  assets.slice(0, 8).forEach((asset) => {
    const row = div('asset-row');
    const title = document.createElement('strong');
    title.textContent = asset.projectCode;
    row.append(
      title,
      span(`${asset.productModel} · ${asset.material} · ${formatDimensions(asset.dimensions || {})}`),
      small(`标签：${(asset.tags || []).join('，') || '无'} · 复用 ${asset.reuseCount || 0} 次`)
    );
    assetPanel.appendChild(row);
  });
}

function renderHistory() {
  clear(historyPanel);
  const filteredJobs = workspace.jobs.filter((job) => workspace.filters.jobStatus === 'all' || job.status === workspace.filters.jobStatus);
  if (!filteredJobs.length) {
    historyPanel.appendChild(paragraph('暂无符合筛选条件的任务。', 'muted'));
    return;
  }

  filteredJobs.slice(0, 10).forEach((job) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `history-row ${workspace.selectedJobId === job.id ? 'selected' : ''}`;
    item.append(
      span(labelStatus(job.status), 'status-pill'),
      span(job.requestCode),
      small(`${labelSelection(job.selectionType)} · ${job.sourceAssetId}`)
    );
    item.addEventListener('click', () => {
      workspace.selectedJobId = job.id;
      persistAndRender();
    });
    historyPanel.appendChild(item);
  });
}

function renderBomColumn(title, items) {
  const section = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = title;
  section.appendChild(heading);

  if (!items.length) {
    section.appendChild(paragraph('暂无条目，等待 Worker 或人工补齐。', 'muted'));
    return section;
  }

  const list = document.createElement('ul');
  items.forEach((item) => {
    const row = document.createElement('li');
    const qty = document.createElement('strong');
    qty.textContent = `${item.qty}${item.unit}`;
    row.append(span(item.name), qty);
    list.appendChild(row);
  });
  section.appendChild(list);
  return section;
}

function advanceActiveJob(nextStatus) {
  const job = activeJob();
  if (!job) return;
  const message = nextStatus === 'failed'
    ? '任务失败：等待工程师处理'
    : labelStatusAction(nextStatus);
  const nextJob = transitionJobStatus(job, nextStatus, message);
  workspace.jobs = workspace.jobs.map((item) => item.id === job.id ? nextJob : item);
  workspace.packages = workspace.packages.map((item) => {
    if (item.jobId !== job.id) return item;
    if (nextStatus === 'completed') return { ...item, status: 'completed' };
    if (nextStatus === 'failed') return { ...item, status: 'blocked' };
    return { ...item, status: 'in_progress' };
  });
  persistAndRender();
}

function depositActivePackage() {
  const request = activeRequest();
  const manifest = activePackage();
  const sourceAsset = workspace.assets.find((asset) => asset.id === activeJob()?.sourceAssetId);
  if (!request || !manifest) return;
  workspace.assets.unshift(createAssetFromPackage(request, manifest, sourceAsset, ['沉淀资产']));
  recomputeMatches();
  persistAndRender();
}

function recomputeMatches() {
  const request = activeRequest();
  state.matches = request ? findModelMatches(request, workspace.assets) : [];
  state.selectedMatch = state.matches[0] || null;
}

function activeRequest() {
  const job = activeJob();
  if (job) {
    return workspace.requests.find((request) => request.id === job.requestId) || null;
  }
  return workspace.requests.find((request) => request.id === workspace.selectedRequestId) || workspace.requests[0] || null;
}

function activeJob() {
  return workspace.jobs.find((job) => job.id === workspace.selectedJobId) || workspace.jobs[0] || null;
}

function activePackage() {
  const job = activeJob();
  if (!job) return null;
  return workspace.packages.find((item) => item.jobId === job.id) || null;
}

function nextStatusOptions(status) {
  return {
    queued: ['running', 'failed'],
    running: ['engineer_review', 'failed'],
    engineer_review: ['completed', 'failed'],
    failed: ['queued']
  }[status] || [];
}

function parseBomLines(value) {
  return String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [type = 'production', sku = '', name = '', qty = '1', unit = '件'] = line.split(',').map((part) => part.trim());
      return { type, sku, name: name || sku || '未命名物料', qty: Number(qty) || 1, unit };
    });
}

function splitTags(value) {
  return String(value || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatDimensions(dimensions) {
  return `${dimensions.width || 0}x${dimensions.depth || 0}x${dimensions.height || 0}`;
}

function labelDecision(decision) {
  return {
    recommend_reuse: '推荐复用',
    manual_review: '人工复核',
    new_model_likely: '倾向新建'
  }[decision] || decision;
}

function labelSelection(selectionType) {
  return {
    reuse: '复用历史模型',
    manual_review: '人工复核后复用',
    new_model: '新建项目模型'
  }[selectionType] || selectionType;
}

function confirmLabel(decision) {
  return {
    recommend_reuse: '确认复用并排队',
    manual_review: '提交人工复核任务',
    new_model_likely: '创建新建模型任务'
  }[decision] || '确认并排队';
}

function labelStatus(status) {
  return {
    queued: '排队中',
    running: '执行中',
    engineer_review: '工程复核',
    completed: '已完成',
    failed: '失败'
  }[status] || status;
}

function labelStatusAction(status) {
  return {
    queued: '重新排队',
    running: '开始执行',
    engineer_review: '进入工程复核',
    completed: '标记完成',
    failed: '标记失败'
  }[status] || status;
}

function labelStep(step) {
  return {
    copy_template: '复制模型模板',
    engineering_review: '工程师复核候选模型',
    engineer_adjustment: '工程师调整确认',
    new_model_shell: '建立新模型工程壳',
    engineer_modeling: '工程师人工建模',
    export_drawings: '导出 PDF / DWG / DXF / STEP',
    extract_bom: '提取并分类 BOM',
    archive_package: '归档工程包和日志'
  }[step] || step;
}

function clear(element) {
  element.replaceChildren();
}

function paragraph(text, className) {
  const node = document.createElement('p');
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function small(text) {
  const node = document.createElement('small');
  node.textContent = text;
  return node;
}

function span(text, className) {
  const node = document.createElement('span');
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function div(className) {
  const node = document.createElement('div');
  if (className) node.className = className;
  return node;
}

function summaryGrid(items, extraClass = '') {
  const list = document.createElement('dl');
  list.className = `summary-grid ${extraClass}`.trim();
  items.forEach(([term, description, descriptionClass]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = term;
    if (descriptionClass) {
      dd.appendChild(span(description, descriptionClass));
    } else {
      dd.textContent = description;
    }
    row.append(dt, dd);
    list.appendChild(row);
  });
  return list;
}

recomputeMatches();
render();
