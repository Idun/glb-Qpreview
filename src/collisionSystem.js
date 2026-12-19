/**
 * 场景与角色统一碰撞系统
 * ------------------------------------------------------------
 * 1. 基于模型世界空间三角形建立 2D 空间哈希网格，支持任意 GLB 室内外场景
 *    （含空心房间、门洞、桌椅、斜坡、柱体、水面），且动态响应图层显隐。
 * 2. 提供角色（走动人物样式 / 手动放置单人模型）统一水平碰撞半径与垂直区间计算。
 * 3. 提供圆-三角形连续滑移推离（MTV）、人物间避让与分离、放置/拖拽防穿模约束。
 */

const IGNORE_MESH_RE = /^(sky|cloud|sun|star|horizon|backdrop|ceiling|roof|top)/i;
const WALK_SURFACE_RE = /^(ground|floor|street|road|plaza|path|sidewalk|lawn|grass|yard|quay|deck|platform|bridge|dock|pier|walkway|terrace|courtyard)/i;
const WATER_MESH_RE = /^(water|river|canal|lake|pond|stream)/i;

function defaultNodeVisible(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * 计算角色（走动人物或独立单人模型）的水平碰撞圆与垂直包围区间
 */
export function getCharacterFootprint(obj, fallbackHeight = 1.6) {
  if (!obj) {
    return { x: 0, z: 0, minY: 0, maxY: fallbackHeight, radius: 0.25, totalH: fallbackHeight };
  }
  const scaleX = Math.abs(obj.scale?.x ?? 1) || 1;
  const scaleY = Math.abs(obj.scale?.y ?? 1) || 1;
  const scaleZ = Math.abs(obj.scale?.z ?? 1) || 1;
  const baseH = obj.userData?.propTotalH || obj.userData?.agentTotalH || fallbackHeight;
  const totalH = Math.max(0.25, baseH * scaleY);
  const wScale = obj.userData?.traitWidthScale ?? 1;
  const dScale = obj.userData?.traitDepthScale ?? 1;
  const baseRadius = Math.max(0.15, baseH * 0.165 * Math.max(wScale, dScale));
  const radius = Math.max(0.12, baseRadius * Math.max(scaleX, scaleZ));
  const y = obj.position?.y ?? 0;
  return {
    x: obj.position?.x ?? 0,
    z: obj.position?.z ?? 0,
    minY: y,
    maxY: y + totalH,
    radius,
    totalH,
  };
}

/**
 * 根据身高与体型特征直接估算碰撞半径（用于尚未实例化网格的预览阶段）
 */
export function estimateCharacterRadius(totalH, traits = null) {
  const wScale = traits?.widthScale ?? 1;
  const dScale = traits?.depthScale ?? 1;
  return Math.max(0.15, totalH * 0.165 * Math.max(wScale, dScale));
}

/**
 * 2D 线段 AB 到点 (px, pz) 的最近点（写入 out.x / out.z 并返回 distSq）
 */
function closestPointOnSeg2D(px, pz, ax, az, bx, bz, out) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  let t = 0;
  if (lenSq > 1e-12) {
    t = ((px - ax) * abx + (pz - az) * abz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const qx = ax + abx * t;
  const qz = az + abz * t;
  const dx = px - qx;
  const dz = pz - qz;
  out.x = qx;
  out.z = qz;
  return dx * dx + dz * dz;
}

/**
 * 判断点 (px, pz) 是否位于 2D 三角形内（非退化时有效）
 */
function pointInTri2D(px, pz, ax, az, bx, bz, cx, cz) {
  const v0x = cx - ax;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1z = bz - az;
  const area = v1x * v0z - v1z * v0x;
  if (Math.abs(area) < 1e-9) return false;
  const v2x = px - ax;
  const v2z = pz - az;
  const d00 = v0x * v0x + v0z * v0z;
  const d01 = v0x * v1x + v0z * v1z;
  const d02 = v0x * v2x + v0z * v2z;
  const d11 = v1x * v1x + v1z * v1z;
  const d12 = v1x * v2x + v1z * v2z;
  const denom = d00 * d11 - d01 * d01;
  if (Math.abs(denom) < 1e-12) return false;
  const inv = 1 / denom;
  const u = (d11 * d02 - d01 * d12) * inv;
  const v = (d00 * d12 - d01 * d02) * inv;
  return u >= 0 && v >= 0 && u + v <= 1;
}

/**
 * 计算水平点 (px, pz) 在 3D 三角形平面上的高度 Y
 */
function evalTriPlaneY(px, pz, ax, ay, az, bx, by, bz, cx, cy, cz, fallbackY) {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (Math.abs(ny) < 1e-5) return fallbackY;
  return ay - (nx * (px - ax) + nz * (pz - az)) / ny;
}

/**
 * 从 modelRoot 提取场景障碍物三角形并构建 2D 空间网格碰撞体
 */
export function createSceneCollisionWorld(THREE, modelRoot, modelBounds, options = {}) {
  const isNodeVisible = options.isNodeVisible || defaultNodeVisible;

  if (!modelRoot || !modelBounds || modelBounds.isEmpty()) {
    return {
      triCount: 0,
      resolveCircleXZ: (pos) => ({ collided: false, x: pos.x, z: pos.z }),
      isCircleClear: () => true,
      refreshVisibility: () => {},
    };
  }

  modelRoot.updateMatrixWorld(true);

  const meshes = [];
  const rawCoords = [];
  const rawMeta = [];
  const rawMeshIdx = [];
  const rawFlags = [];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const meshBox = new THREE.Box3();

  const bMinX = modelBounds.min.x;
  const bMaxX = modelBounds.max.x;
  const bMinZ = modelBounds.min.z;
  const bMaxZ = modelBounds.max.z;

  modelRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const name = obj.name || '';
    if (IGNORE_MESH_RE.test(name)) return;

    const posAttr = obj.geometry.attributes?.position;
    if (!posAttr || posAttr.count < 3) return;

    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    if (!obj.geometry.boundingBox || obj.geometry.boundingBox.isEmpty()) return;
    meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
    if (meshBox.isEmpty()) return;

    const isWater = WATER_MESH_RE.test(name);
    const isWalkNamed = WALK_SURFACE_RE.test(name);
    const meshIdx = meshes.length;
    meshes.push(obj);

    const indexAttr = obj.geometry.index;
    const totalTris = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
    // 超高精度扫描网格按步长采样，兼顾碰撞精度与建网耗时
    const stride = totalTris > 24000 ? Math.ceil(totalTris / 16000) : 1;
    const mat = obj.matrixWorld;

    for (let t = 0; t < totalTris; t += stride) {
      let i0, i1, i2;
      if (indexAttr) {
        i0 = indexAttr.getX(t * 3);
        i1 = indexAttr.getX(t * 3 + 1);
        i2 = indexAttr.getX(t * 3 + 2);
      } else {
        i0 = t * 3;
        i1 = t * 3 + 1;
        i2 = t * 3 + 2;
      }

      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mat);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mat);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mat);

      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      nrm.crossVectors(e1, e2);
      const lenSq = nrm.lengthSq();
      if (lenSq < 1e-10) continue;
      const absNy = Math.abs(nrm.y) / Math.sqrt(lenSq);

      // 命名地面/街道/桥面中的平坦面片不作为水平障碍
      if (isWalkNamed && absNy > 0.72) continue;

      const triMinY = Math.min(vA.y, vB.y, vC.y);
      const triMaxY = Math.max(vA.y, vB.y, vC.y);

      rawCoords.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
      rawMeta.push(triMinY, triMaxY, absNy);
      rawMeshIdx.push(meshIdx);
      rawFlags.push(isWater ? 1 : 0);
    }
  });

  const triCount = rawMeshIdx.length;
  if (triCount === 0) {
    return {
      triCount: 0,
      resolveCircleXZ: (pos) => ({ collided: false, x: pos.x, z: pos.z }),
      isCircleClear: () => true,
      refreshVisibility: () => {},
    };
  }

  const triCoords = new Float32Array(rawCoords);
  const triMeta = new Float32Array(rawMeta);
  const triMeshIdx = new Int32Array(rawMeshIdx);
  const triFlags = new Uint8Array(rawFlags);
  const meshVisibleCache = new Uint8Array(meshes.length);

  function refreshVisibility() {
    for (let i = 0; i < meshes.length; i++) {
      meshVisibleCache[i] = isNodeVisible(meshes[i]) ? 1 : 0;
    }
  }
  refreshVisibility();

  // 构建 40×40 均匀 2D 空间网格（CSR 压缩行存储）
  const pad = 0.6;
  const minX = bMinX - pad;
  const maxX = bMaxX + pad;
  const minZ = bMinZ - pad;
  const maxZ = bMaxZ + pad;
  const spanX = Math.max(0.5, maxX - minX);
  const spanZ = Math.max(0.5, maxZ - minZ);
  const gx = 40;
  const gz = 40;
  const totalCells = gx * gz;
  const invCellX = gx / spanX;
  const invCellZ = gz / spanZ;

  const cellCounts = new Int32Array(totalCells);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const tx0 = Math.min(triCoords[o], triCoords[o + 3], triCoords[o + 6]);
    const tx1 = Math.max(triCoords[o], triCoords[o + 3], triCoords[o + 6]);
    const tz0 = Math.min(triCoords[o + 2], triCoords[o + 5], triCoords[o + 8]);
    const tz1 = Math.max(triCoords[o + 2], triCoords[o + 5], triCoords[o + 8]);

    let cx0 = Math.floor((tx0 - minX) * invCellX);
    let cx1 = Math.floor((tx1 - minX) * invCellX);
    let cz0 = Math.floor((tz0 - minZ) * invCellZ);
    let cz1 = Math.floor((tz1 - minZ) * invCellZ);
    if (cx1 < 0 || cx0 >= gx || cz1 < 0 || cz0 >= gz) continue;
    cx0 = Math.max(0, cx0);
    cx1 = Math.min(gx - 1, cx1);
    cz0 = Math.max(0, cz0);
    cz1 = Math.min(gz - 1, cz1);

    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iz = cz0; iz <= cz1; iz++) {
        cellCounts[ix * gz + iz]++;
      }
    }
  }

  const cellOffsets = new Int32Array(totalCells + 1);
  let totalEntries = 0;
  for (let c = 0; c < totalCells; c++) {
    cellOffsets[c] = totalEntries;
    totalEntries += cellCounts[c];
  }
  cellOffsets[totalCells] = totalEntries;

  const cellFill = new Int32Array(totalCells);
  const cellTris = new Int32Array(totalEntries);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const tx0 = Math.min(triCoords[o], triCoords[o + 3], triCoords[o + 6]);
    const tx1 = Math.max(triCoords[o], triCoords[o + 3], triCoords[o + 6]);
    const tz0 = Math.min(triCoords[o + 2], triCoords[o + 5], triCoords[o + 8]);
    const tz1 = Math.max(triCoords[o + 2], triCoords[o + 5], triCoords[o + 8]);

    let cx0 = Math.floor((tx0 - minX) * invCellX);
    let cx1 = Math.floor((tx1 - minX) * invCellX);
    let cz0 = Math.floor((tz0 - minZ) * invCellZ);
    let cz1 = Math.floor((tz1 - minZ) * invCellZ);
    if (cx1 < 0 || cx0 >= gx || cz1 < 0 || cz0 >= gz) continue;
    cx0 = Math.max(0, cx0);
    cx1 = Math.min(gx - 1, cx1);
    cz0 = Math.max(0, cz0);
    cz1 = Math.min(gz - 1, cz1);

    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iz = cz0; iz <= cz1; iz++) {
        const cid = ix * gz + iz;
        const pos = cellOffsets[cid] + cellFill[cid]++;
        cellTris[pos] = t;
      }
    }
  }

  // 预分配查询缓存，确保热循环零 GC 分配
  const visited = new Int32Array(triCount);
  let stamp = 0;
  const segBest = { x: 0, z: 0 };
  const segTmp = { x: 0, z: 0 };

  function nextStamp() {
    stamp += 1;
    if (stamp >= 0x7fffffff) {
      visited.fill(0);
      stamp = 1;
    }
    return stamp;
  }

  function triangleBlocksCircle(t, px, pz, r, rSq, bodyLo, bodyHi, footY, stepTol) {
    if (!meshVisibleCache[triMeshIdx[t]]) return null;

    const mo = t * 3;
    const tMinY = triMeta[mo];
    const tMaxY = triMeta[mo + 1];
    const absNy = triMeta[mo + 2];
    const isWater = triFlags[t] === 1;

    if (isWater) {
      if (tMaxY < footY - 0.35 || tMinY > bodyHi) return null;
    } else {
      if (tMaxY <= bodyLo || tMinY >= bodyHi) return null;
    }

    const o = t * 9;
    const ax = triCoords[o], ay = triCoords[o + 1], az = triCoords[o + 2];
    const bx = triCoords[o + 3], by = triCoords[o + 4], bz = triCoords[o + 5];
    const cx = triCoords[o + 6], cy = triCoords[o + 7], cz = triCoords[o + 8];

    const tx0 = Math.min(ax, bx, cx);
    const tx1 = Math.max(ax, bx, cx);
    const tz0 = Math.min(az, bz, cz);
    const tz1 = Math.max(az, bz, cz);
    if (px + r < tx0 || px - r > tx1 || pz + r < tz0 || pz - r > tz1) return null;

    const inside = pointInTri2D(px, pz, ax, az, bx, bz, cx, cz);

    // 脚下平缓坡面/台阶（非水面）在角色位置处高度不高于步高时，允许踩踏走过
    if (!isWater && absNy > 0.65) {
      const surfaceY = evalTriPlaneY(px, pz, ax, ay, az, bx, by, bz, cx, cy, cz, tMaxY);
      if (surfaceY <= footY + stepTol) {
        return null;
      }
    }

    // 计算 2D 三角形三条边到圆心的最近点
    let bestDistSq = closestPointOnSeg2D(px, pz, ax, az, bx, bz, segBest);
    let dSq = closestPointOnSeg2D(px, pz, bx, bz, cx, cz, segTmp);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      segBest.x = segTmp.x;
      segBest.z = segTmp.z;
    }
    dSq = closestPointOnSeg2D(px, pz, cx, cz, ax, az, segTmp);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      segBest.x = segTmp.x;
      segBest.z = segTmp.z;
    }

    if (inside) {
      const edgeDist = Math.sqrt(bestDistSq);
      let nx = 1;
      let nz = 0;
      if (edgeDist > 1e-6) {
        nx = (segBest.x - px) / edgeDist;
        nz = (segBest.z - pz) / edgeDist;
      }
      const push = edgeDist + r + 0.002;
      return { pushX: nx * push, pushZ: nz * push };
    }

    if (bestDistSq >= rSq) return null;

    const dist = Math.sqrt(bestDistSq);
    let nx = 1;
    let nz = 0;
    if (dist > 1e-6) {
      nx = (px - segBest.x) / dist;
      nz = (pz - segBest.z) / dist;
    }
    const push = r - dist + 0.0015;
    return { pushX: nx * push, pushZ: nz * push };
  }

  function resolveCircleXZ(pos, radius, footY, charH, { iterations = 3, stepTolOverride = null } = {}) {
    let px = pos.x;
    let pz = pos.z;
    const r = Math.max(0.08, radius);
    const rSq = r * r;
    const stepTol = stepTolOverride ?? Math.min(0.22, charH * 0.14);
    const bodyLo = footY + stepTol;
    const bodyHi = footY + Math.max(0.3, charH - 0.05);
    let collided = false;

    for (let iter = 0; iter < iterations; iter++) {
      let cx0 = Math.floor((px - r - minX) * invCellX);
      let cx1 = Math.floor((px + r - minX) * invCellX);
      let cz0 = Math.floor((pz - r - minZ) * invCellZ);
      let cz1 = Math.floor((pz + r - minZ) * invCellZ);
      if (cx1 < 0 || cx0 >= gx || cz1 < 0 || cz0 >= gz) break;
      cx0 = Math.max(0, cx0);
      cx1 = Math.min(gx - 1, cx1);
      cz0 = Math.max(0, cz0);
      cz1 = Math.min(gz - 1, cz1);

      const curStamp = nextStamp();
      let movedInIter = false;

      for (let ix = cx0; ix <= cx1; ix++) {
        for (let iz = cz0; iz <= cz1; iz++) {
          const cid = ix * gz + iz;
          const start = cellOffsets[cid];
          const end = cellOffsets[cid + 1];
          for (let idx = start; idx < end; idx++) {
            const t = cellTris[idx];
            if (visited[t] === curStamp) continue;
            visited[t] = curStamp;
            const res = triangleBlocksCircle(t, px, pz, r, rSq, bodyLo, bodyHi, footY, stepTol);
            if (res) {
              px += res.pushX;
              pz += res.pushZ;
              collided = true;
              movedInIter = true;
            }
          }
        }
      }
      if (!movedInIter) break;
    }

    if (collided) {
      pos.x = px;
      pos.z = pz;
    }
    return { collided, x: px, z: pz };
  }

  function isCircleClear(px, pz, radius, footY, charH) {
    const r = Math.max(0.08, radius);
    const rSq = r * r;
    const stepTol = Math.min(0.22, charH * 0.14);
    const bodyLo = footY + stepTol;
    const bodyHi = footY + Math.max(0.3, charH - 0.05);

    let cx0 = Math.floor((px - r - minX) * invCellX);
    let cx1 = Math.floor((px + r - minX) * invCellX);
    let cz0 = Math.floor((pz - r - minZ) * invCellZ);
    let cz1 = Math.floor((pz + r - minZ) * invCellZ);
    if (cx1 < 0 || cx0 >= gx || cz1 < 0 || cz0 >= gz) return true;
    cx0 = Math.max(0, cx0);
    cx1 = Math.min(gx - 1, cx1);
    cz0 = Math.max(0, cz0);
    cz1 = Math.min(gz - 1, cz1);

    const curStamp = nextStamp();
    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iz = cz0; iz <= cz1; iz++) {
        const cid = ix * gz + iz;
        const start = cellOffsets[cid];
        const end = cellOffsets[cid + 1];
        for (let idx = start; idx < end; idx++) {
          const t = cellTris[idx];
          if (visited[t] === curStamp) continue;
          visited[t] = curStamp;
          if (triangleBlocksCircle(t, px, pz, r, rSq, bodyLo, bodyHi, footY, stepTol)) {
            return false;
          }
        }
      }
    }
    return true;
  }

  return {
    triCount,
    resolveCircleXZ,
    isCircleClear,
    refreshVisibility,
  };
}

/**
 * 判断两个角色的垂直包围区间是否存在重叠（避免上下楼层互相误挡）
 */
export function verticalBandsOverlap(minYa, maxYa, minYb, maxYb, tol = 0.06) {
  return maxYa > minYb + tol && maxYb > minYa + tol;
}

/**
 * 检查水平点 (x, z) 是否与一组角色列表中的任一成员发生碰撞
 */
export function isBlockedByCharacters(x, z, radius, minY, maxY, characters, excludeObj = null, pad = 0.03) {
  if (!characters || !characters.length) return false;
  for (let i = 0; i < characters.length; i++) {
    const c = characters[i];
    if (!c || c === excludeObj || !c.visible) continue;
    const fp = getCharacterFootprint(c);
    if (!verticalBandsOverlap(minY, maxY, fp.minY, fp.maxY)) continue;
    const minDist = radius + fp.radius + pad;
    const dx = x - fp.x;
    const dz = z - fp.z;
    if (dx * dx + dz * dz < minDist * minDist) {
      return true;
    }
  }
  return false;
}

/**
 * 将给定位置 (pos.x, pos.z) 从重叠的其他角色和场景碰撞体中分离出来（用于拖入预览/放置/移动单人模型）
 */
export function resolveCharacterPlacement(
  pos,
  radius,
  charH,
  {
    sceneCollider = null,
    otherCharacters = [],
    excludeObj = null,
    pad = 0.04,
    iterations = 4,
  } = {}
) {
  const work = { x: pos.x, z: pos.z };
  const minY = pos.y;
  const maxY = pos.y + Math.max(0.25, charH);
  let adjusted = false;

  for (let iter = 0; iter < iterations; iter++) {
    let moved = false;

    for (let i = 0; i < otherCharacters.length; i++) {
      const other = otherCharacters[i];
      if (!other || other === excludeObj || !other.visible) continue;
      const fp = getCharacterFootprint(other);
      if (!verticalBandsOverlap(minY, maxY, fp.minY, fp.maxY)) continue;

      const minDist = radius + fp.radius + pad;
      const dx = work.x - fp.x;
      const dz = work.z - fp.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const d = Math.sqrt(dSq);
        let nx = 1;
        let nz = 0;
        if (d > 1e-5) {
          nx = dx / d;
          nz = dz / d;
        } else {
          // 中心重合时按黄金角错开，避免多个模型重叠在同一点无法推开
          const angle = (i * 2.399963) % (Math.PI * 2);
          nx = Math.cos(angle);
          nz = Math.sin(angle);
        }
        const push = minDist - d + 0.002;
        work.x += nx * push;
        work.z += nz * push;
        moved = true;
        adjusted = true;
      }
    }

    if (sceneCollider) {
      const res = sceneCollider.resolveCircleXZ(work, radius, minY, charH, { iterations: 2 });
      if (res.collided) {
        moved = true;
        adjusted = true;
      }
    }

    if (!moved) break;
  }

  if (adjusted) {
    pos.x = work.x;
    pos.z = work.z;
  }
  return adjusted;
}
