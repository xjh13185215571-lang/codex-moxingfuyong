import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildEngineeringPackage,
  createAssetFromPackage,
  createEngineeringRequest,
  createJobFromMatch,
  createJobFromSelection,
  findModelMatches,
  transitionJobStatus
} from '../src/engineering.js';

const assets = [
  {
    id: 'asset-1001',
    projectCode: 'QP-ELEV-2025-017',
    productModel: '轿厢装饰-A',
    material: '不锈钢',
    dimensions: { width: 1600, depth: 1400, height: 2400 },
    tags: ['轿厢', '镜面', '标准结构'],
    files: ['A.iam', 'A.idw'],
    bomItems: [
      { sku: 'SS-304-12', name: '304不锈钢板', qty: 12, unit: '张', type: 'purchase' },
      { sku: 'PK-001', name: '装箱木箱', qty: 1, unit: '套', type: 'packing' }
    ],
    reuseCount: 8,
    updatedAt: '2026-05-12'
  },
  {
    id: 'asset-1002',
    projectCode: 'QP-ELEV-2025-031',
    productModel: '门套-B',
    material: '碳钢',
    dimensions: { width: 900, depth: 220, height: 2100 },
    tags: ['门套', '喷涂'],
    files: ['B.ipt', 'B.idw'],
    bomItems: [],
    reuseCount: 3,
    updatedAt: '2026-04-22'
  }
];

describe('engineering package MVP domain', () => {
  it('normalizes a sales order into a traceable engineering request', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });

    assert.equal(request.status, 'draft');
    assert.equal(request.requestCode.startsWith('ER-'), true);
    assert.deepEqual(request.requiredOutputs, ['PDF', 'DWG', 'DXF', 'STEP', '采购BOM', '生产BOM', '装箱BOM']);
  });

  it('rejects invalid order quantities and dimensions before creating a request', () => {
    assert.throws(() => createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 0,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: ''
    }), /quantity must be a positive number/);

    assert.throws(() => createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: -1, height: 2400 },
      specialRequirements: ''
    }), /depth must be a positive number/);
  });

  it('ranks similar model assets by model, material, dimensions, and tags', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });

    const matches = findModelMatches(request, assets);

    assert.equal(matches[0].asset.id, 'asset-1001');
    assert.equal(matches[0].decision, 'recommend_reuse');
    assert.equal(matches[0].score >= 80, true);
    assert.equal(matches[1].decision, 'new_model_likely');
  });

  it('creates a queued Inventor job from an engineer-approved asset selection', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });

    const job = createJobFromSelection(request, assets[0], 'reuse');

    assert.equal(job.status, 'queued');
    assert.equal(job.workerType, 'inventor_automation');
    assert.equal(job.sourceAssetId, 'asset-1001');
    assert.deepEqual(job.steps, ['copy_template', 'engineer_adjustment', 'export_drawings', 'extract_bom', 'archive_package']);
  });

  it('does not force weak matches into the direct reuse workflow', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '完全不同型号',
      quantity: 2,
      material: '铝板',
      dimensions: { width: 3000, depth: 3000, height: 3000 },
      specialRequirements: ''
    });

    const [match] = findModelMatches(request, assets);
    const job = createJobFromMatch(request, match);

    assert.equal(match.decision, 'new_model_likely');
    assert.equal(job.selectionType, 'new_model');
    assert.deepEqual(job.steps, ['new_model_shell', 'engineer_modeling', 'export_drawings', 'extract_bom', 'archive_package']);
  });

  it('builds a standard engineering package manifest without pretending to render Inventor files in-browser', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });
    const job = createJobFromSelection(request, assets[0], 'reuse');

    const engineeringPackage = buildEngineeringPackage(request, assets[0], job);

    assert.equal(engineeringPackage.status, 'ready_for_worker');
    assert.equal(engineeringPackage.previewPolicy, 'metadata_and_download_only');
    assert.deepEqual(engineeringPackage.folders, ['01-models', '02-drawings', '03-bom', '04-process', '05-quality', '06-exports', '07-logs']);
    assert.equal(engineeringPackage.bom.purchase.length, 1);
    assert.equal(engineeringPackage.bom.packing.length, 1);
  });

  it('advances jobs through the expected engineering lifecycle with visible logs', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });
    const job = createJobFromSelection(request, assets[0], 'reuse');

    const running = transitionJobStatus(job, 'running', 'Worker 已开始复制模板');
    const review = transitionJobStatus(running, 'engineer_review', '工程师确认尺寸变更');
    const completed = transitionJobStatus(review, 'completed', '工程包已归档');

    assert.equal(completed.status, 'completed');
    assert.equal(completed.logs.length, 4);
    assert.equal(completed.logs.at(-1).message, '工程包已归档');
  });

  it('rejects invalid job status transitions so task history stays truthful', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });
    const job = createJobFromSelection(request, assets[0], 'reuse');

    assert.throws(() => transitionJobStatus(job, 'completed', '跳过执行'), /cannot transition job/);
  });

  it('deposits a completed engineering package back into the model asset library', () => {
    const request = createEngineeringRequest({
      customerName: '上海迅达项目',
      productModel: '轿厢装饰-A',
      quantity: 2,
      material: '不锈钢',
      dimensions: { width: 1620, depth: 1400, height: 2400 },
      specialRequirements: '镜面板，保留标准结构'
    });
    const job = transitionJobStatus(
      transitionJobStatus(
        transitionJobStatus(createJobFromSelection(request, assets[0], 'reuse'), 'running', '开始'),
        'engineer_review',
        '复核'
      ),
      'completed',
      '完成'
    );
    const engineeringPackage = buildEngineeringPackage(request, assets[0], job);

    const newAsset = createAssetFromPackage(request, engineeringPackage, assets[0], ['镜面', '沉淀']);

    assert.equal(newAsset.productModel, request.productModel);
    assert.equal(newAsset.material, request.material);
    assert.deepEqual(newAsset.dimensions, request.dimensions);
    assert.equal(newAsset.sourcePackageId, engineeringPackage.id);
    assert.equal(newAsset.reuseCount, 0);
    assert.equal(newAsset.tags.includes('沉淀'), true);
  });
});
