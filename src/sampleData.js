export const modelAssets = [
  {
    id: 'asset-1001',
    projectCode: 'QP-ELEV-2025-017',
    productModel: '轿厢装饰-A',
    material: '不锈钢',
    dimensions: { width: 1600, depth: 1400, height: 2400 },
    tags: ['轿厢', '镜面', '标准结构'],
    files: ['car-decoration-A.iam', 'car-decoration-A.idw', 'car-decoration-A.xlsx'],
    bomItems: [
      { sku: 'SS-304-12', name: '304不锈钢板', qty: 12, unit: '张', type: 'purchase' },
      { sku: 'AL-RAIL-02', name: '装饰压条', qty: 18, unit: '米', type: 'production' },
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
    tags: ['门套', '喷涂', '折弯'],
    files: ['door-frame-B.ipt', 'door-frame-B.idw'],
    bomItems: [
      { sku: 'CS-020', name: '碳钢折弯件', qty: 6, unit: '件', type: 'production' }
    ],
    reuseCount: 3,
    updatedAt: '2026-04-22'
  },
  {
    id: 'asset-1003',
    projectCode: 'QP-ELEV-2026-006',
    productModel: '轿厢装饰-A',
    material: '不锈钢',
    dimensions: { width: 1700, depth: 1500, height: 2400 },
    tags: ['轿厢', '拉丝', '非标尺寸'],
    files: ['car-decoration-wide.iam', 'car-decoration-wide.idw', 'wide-bom.xlsx'],
    bomItems: [
      { sku: 'SS-304-BR', name: '拉丝不锈钢板', qty: 15, unit: '张', type: 'purchase' },
      { sku: 'PK-003', name: '加宽装箱木箱', qty: 1, unit: '套', type: 'packing' }
    ],
    reuseCount: 5,
    updatedAt: '2026-05-30'
  }
];
