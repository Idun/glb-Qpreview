/* ============================================================
 * Polyfork 场景资产管理模块（src/polyforkScene.js）
 * - 负责 Polyfork GLB 模型的异步加载、模板缓存、底部中心枢轴归一化
 * - 提供拖入实时预览包围盒、智能场景比例适配、吸附落地、选择与安全释放
 * - 独立于人物道具系统，按当前打开场景名称在 localStorage 持久化
 * ==========================================================*/
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const POLYFORK_STORAGE_PREFIX = 'glb_studio_polyfork_assets_v1:';
const SOLE_EPS = 0.002;
const FALLBACK_SCALE_CLAMP_MAX = 50;
const FALLBACK_SCALE_CLAMP_MIN = 0.08;

/**
 * 各类别 Polyfork 模型在已打开场景中的尺寸比例上限与适配规则
 * - maxFoot：相对场景水平跨度 footprint = max(sizeX, sizeZ) 的上限比例
 * - maxH：相对场景高度 sizeY 的上限比例
 * - maxSpan：相对场景三维最大跨度 sceneSpan 的上限比例
 * - minSpan：相对场景跨度的最小可视下限比例
 * - maxUp：小模型允许自动放大的最大倍率
 * - emptyMax：空场景下单个资产的最大米制边长上限
 * - fitRatio：点击「适配」按钮时的推荐目标比例
 */
const CLASS_SCALE_RULES = {
  hand:       { maxFoot: 0.08, maxH: 0.22, maxSpan: 0.10, minSpan: 0.025, maxUp: 2.5, emptyMax: 1.2,  fitRatio: 0.08 },
  attachment: { maxFoot: 0.08, maxH: 0.22, maxSpan: 0.10, minSpan: 0.025, maxUp: 2.5, emptyMax: 1.2,  fitRatio: 0.08 },
  prop:       { maxFoot: 0.18, maxH: 0.48, maxSpan: 0.22, minSpan: 0.032, maxUp: 3.0, emptyMax: 3.0,  fitRatio: 0.14 },
  character:  { maxFoot: 0.16, maxH: 0.58, maxSpan: 0.22, minSpan: 0.060, maxUp: 3.0, emptyMax: 2.2,  fitRatio: 0.16 },
  animal:     { maxFoot: 0.16, maxH: 0.42, maxSpan: 0.20, minSpan: 0.045, maxUp: 3.0, emptyMax: 1.8,  fitRatio: 0.14 },
  vehicle:    { maxFoot: 0.28, maxH: 0.42, maxSpan: 0.32, minSpan: 0.090, maxUp: 3.0, emptyMax: 5.5,  fitRatio: 0.24 },
  building:   { maxFoot: 0.42, maxH: 0.78, maxSpan: 0.45, minSpan: 0.160, maxUp: 6.0, emptyMax: 12.0, fitRatio: 0.36 },
  terrain:    { maxFoot: 0.65, maxH: 0.55, maxSpan: 0.68, minSpan: 0.250, maxUp: 6.0, emptyMax: 18.0, fitRatio: 0.55 },
  ultra:      { maxFoot: 0.20, maxH: 0.48, maxSpan: 0.24, minSpan: 0.035, maxUp: 3.0, emptyMax: 3.5,  fitRatio: 0.16 },
};

function getScaleRuleForClass(assetClass, sceneSpan = 0) {
  const key = String(assetClass || 'prop').toLowerCase();
  const base = CLASS_SCALE_RULES[key] || CLASS_SCALE_RULES.prop;
  // 室内/小尺度场景（<14m）下进一步收紧载具比例，避免轿车占满整个房间
  if (key === 'vehicle' && sceneSpan > 0 && sceneSpan < 14) {
    return { ...base, maxFoot: 0.24, maxH: 0.36, maxSpan: 0.28, fitRatio: 0.20 };
  }
  return base;
}

/**
 * 纯函数：根据资产类别、原始尺寸及当前场景包围盒尺寸计算合理缩放倍率
 */
export function computePolyforkSmartScale(rawSize, {
  assetClass = 'prop',
  sceneSize = null,
  forceFitRatio = 0,
} = {}) {
  const rawX = Math.max(0.05, Number(rawSize?.x) || 1);
  const rawY = Math.max(0.05, Number(rawSize?.y) || 1);
  const rawZ = Math.max(0.05, Number(rawSize?.z) || 1);
  const assetHoriz = Math.max(rawX, rawZ);
  const assetMax = Math.max(assetHoriz, rawY);

  const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const hasScene = Boolean(
    sceneSize && (Number(sceneSize.x) > 0 || Number(sceneSize.y) > 0 || Number(sceneSize.z) > 0)
  );

  if (!hasScene) {
    const rule = getScaleRuleForClass(assetClass, 0);
    if (forceFitRatio !== 0) {
      const ratio = forceFitRatio === -1 ? rule.fitRatio : forceFitRatio;
      const target = Math.min(rule.emptyMax, Math.max(1.2, 4 * (ratio / 0.2)));
      return { scale: clampNum(target / assetMax, FALLBACK_SCALE_CLAMP_MIN, 12), reason: 'manual-fit' };
    }
    if (assetMax > rule.emptyMax) {
      return { scale: clampNum(rule.emptyMax / assetMax, 0.02, 1), reason: 'fit-down' };
    }
    if (assetMax < FALLBACK_SCALE_CLAMP_MIN) {
      return { scale: clampNum(0.6 / assetMax, 1, rule.maxUp), reason: 'fit-up' };
    }
    return { scale: 1, reason: 'natural' };
  }

  const sX = Math.max(0.2, Number(sceneSize.x) || 0.2);
  const sY = Math.max(0.2, Number(sceneSize.y) || 0.2);
  const sZ = Math.max(0.2, Number(sceneSize.z) || 0.2);
  const sceneFootprint = Math.max(sX, sZ, 0.5);
  const sceneSpan = Math.max(sceneFootprint, sY, 0.5);
  const rule = getScaleRuleForClass(assetClass, sceneSpan);

  if (forceFitRatio !== 0) {
    const ratio = forceFitRatio === -1 ? rule.fitRatio : forceFitRatio;
    const targetDiag = Math.max(0.2, sceneSpan * ratio);
    const targetHoriz = Math.max(0.2, sceneFootprint * Math.min(rule.maxFoot, ratio * 1.15));
    const targetH = Math.max(0.2, sY * Math.min(rule.maxH, Math.max(0.28, ratio * 1.6)));
    const scale = Math.min(
      targetDiag / assetMax,
      targetHoriz / assetHoriz,
      targetH / rawY,
    );
    return { scale: clampNum(scale, 0.02, 40), reason: 'manual-fit' };
  }

  const maxHoriz = Math.max(0.18, sceneFootprint * rule.maxFoot);
  const maxHeight = Math.max(0.22, sY * rule.maxH);
  const maxDiag = Math.max(0.25, sceneSpan * rule.maxSpan);

  const downScale = Math.min(
    maxHoriz / assetHoriz,
    maxHeight / rawY,
    maxDiag / assetMax,
  );
  if (downScale < 0.98) {
    return { scale: clampNum(downScale, 0.02, 1), reason: 'fit-down' };
  }

  const minDiag = Math.max(0.08, sceneSpan * rule.minSpan);
  if (assetMax < minDiag) {
    const desired = Math.min(
      minDiag / assetMax * 1.35,
      downScale,
      rule.maxUp,
    );
    if (desired > 1.05) {
      return { scale: clampNum(desired, 1, rule.maxUp), reason: 'fit-up' };
    }
  }

  return { scale: 1, reason: 'natural' };
}

/**
 * 规范化 Polyfork 资产对象，提取稳定的下载链接与尺寸元数据
 */
export function normalizePolyforkAsset(raw) {
  if (!raw || !raw.id) return null;
  const glbUrl = raw.download?.glb
    || raw.glbUrl
    || raw.preview_glb
    || `https://polyfork.dev/cdn/${encodeURIComponent(raw.id)}.glb`;
  const sizeX = Number(raw.size_m?.x) || 1;
  const sizeY = Number(raw.size_m?.y) || 1;
  const sizeZ = Number(raw.size_m?.z) || 1;
  return {
    id: String(raw.id),
    title: String(raw.title || raw.id),
    class: String(raw.class || 'prop'),
    triangles: Number(raw.triangles || raw.preview_triangles || 0),
    thumbnail: String(raw.thumbnail || `https://polyfork.dev/files/${encodeURIComponent(raw.id)}/renders/hero.png`),
    page: String(raw.page || `https://polyfork.dev/asset/${encodeURIComponent(raw.id)}`),
    glbUrl,
    previewGlbUrl: String(raw.preview_glb || ''),
    free: raw.free !== false,
    size_m: {
      x: Math.max(0.05, sizeX),
      y: Math.max(0.05, sizeY),
      z: Math.max(0.05, sizeZ),
    },
  };
}

/**
 * 创建 Polyfork 场景管理器
 */
export function createPolyforkSceneManager(deps) {
  const {
    THREE,
    scene,
    camera,
    orbit,
    getModelRoot,
    getModelBounds,
    getHorizonGroundY,
    findSupportGroundY,
    isPointOverViewport,
    raycastSceneDropPoint,
    selectTarget,
    getSelectedObject,
    getTransformMode,
    setTransformMode,
    updateBoxHelper,
    markPreviewDirty,
    onTargetRemoved,
    flash,
    onStateChange,
    onBeforeMutate,
    onAfterMutate,
  } = deps;

  const root = new THREE.Group();
  root.name = 'polyfork_assets_root';
  scene.add(root);

  const items = [];
  const gltfLoader = new GLTFLoader();
  gltfLoader.setCrossOrigin('anonymous');

  // 以 glbUrl 为键的引用计数模板缓存：最后一个实例删除时立即释放几何、材质与全部贴图
  const templateCache = new Map();
  let nextSeq = 1;
  let dragPreview = null;
  let activeModelKey = 'default';

  const _tmpVec = new THREE.Vector3();
  const _tmpBox = new THREE.Box3();
  const _tmpSize = new THREE.Vector3();
  const _tmpCenter = new THREE.Vector3();

  function isSelfOrDescendant(node, ancestor) {
    let cur = node;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parent;
    }
    return false;
  }

  function findPolyforkRoot(obj) {
    let cur = obj;
    while (cur) {
      if (cur.userData?.isPolyforkAsset) return cur;
      if (cur.userData?.polyforkRoot?.userData?.isPolyforkAsset) return cur.userData.polyforkRoot;
      cur = cur.parent;
    }
    return null;
  }

  function syncAssetSkeletons(group) {
    if (!group) return;
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton) {
        if (typeof o.skeleton.update === 'function') o.skeleton.update();
      }
    });
  }

  function computeAccurateBounds(node, outBox) {
    outBox.makeEmpty();
    node.updateMatrixWorld(true);
    node.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton && typeof o.skeleton.update === 'function') {
        o.skeleton.update();
      }
    });
    outBox.setFromObject(node);
    const valid = !outBox.isEmpty()
      && Number.isFinite(outBox.min.x) && Number.isFinite(outBox.min.y) && Number.isFinite(outBox.min.z)
      && Number.isFinite(outBox.max.x) && Number.isFinite(outBox.max.y) && Number.isFinite(outBox.max.z);
    if (!valid) outBox.makeEmpty();
    return valid;
  }

  function disposeSingleTexture(tex, disposedTextures) {
    if (!tex || !tex.isTexture) return;
    if (disposedTextures.has(tex)) return;
    disposedTextures.add(tex);
    if (typeof tex.dispose === 'function') tex.dispose();
    const imgData = tex.source?.data || tex.image;
    if (imgData && typeof ImageBitmap !== 'undefined' && imgData instanceof ImageBitmap && typeof imgData.close === 'function') {
      try { imgData.close(); } catch (_) {}
    }
  }

  function disposeMaterialDeep(mat, { disposeTextures = false, disposedTextures = new Set() } = {}) {
    if (!mat) return;
    if (disposeTextures) {
      for (const key of Object.keys(mat)) {
        const val = mat[key];
        if (val && val.isTexture) {
          disposeSingleTexture(val, disposedTextures);
        }
      }
    }
    if (mat.userData) {
      delete mat.userData._origMat;
    }
    if (typeof mat.dispose === 'function') {
      mat.dispose();
    }
  }

  function disposeObject3DDeep(obj, { disposeGeometry = true, disposeMaterial = true, disposeTextures = false } = {}) {
    if (!obj) return;
    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposedTextures = new Set();
    obj.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton) {
        if (o.skeleton.boneTexture) {
          disposeSingleTexture(o.skeleton.boneTexture, disposedTextures);
        }
        if (typeof o.skeleton.dispose === 'function') {
          o.skeleton.dispose();
        }
      }
      if (disposeGeometry && o.geometry && !disposedGeos.has(o.geometry) && typeof o.geometry.dispose === 'function') {
        disposedGeos.add(o.geometry);
        o.geometry.dispose();
      }
      if (disposeMaterial && o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (!m || disposedMats.has(m)) return;
          disposedMats.add(m);
          disposeMaterialDeep(m, { disposeTextures, disposedTextures });
        });
      }
      if (o.userData) {
        delete o.userData.polyforkRoot;
        delete o.userData._pfSharedGeometry;
        delete o.userData._origMat;
      }
    });
  }

  function evictTemplateEntry(entry) {
    if (!entry || entry.disposed) return;
    entry.disposed = true;
    if (templateCache.get(entry.key) === entry) {
      templateCache.delete(entry.key);
    }
    if (entry.data?.scene) {
      disposeObject3DDeep(entry.data.scene, {
        disposeGeometry: true,
        disposeMaterial: true,
        disposeTextures: true,
      });
      entry.data.scene.clear?.();
      entry.data = null;
    }
    // 同步清理 Three.js 文件缓存（如全局开启）
    if (THREE.Cache?.enabled) {
      if (entry.glbUrl) THREE.Cache.remove(entry.glbUrl);
      if (entry.fallbackUrl) THREE.Cache.remove(entry.fallbackUrl);
    }
  }

  function releaseTemplateRef(group) {
    const cacheKey = group?.userData?._pfCacheKey;
    if (!cacheKey || !group.userData._pfRefCounted) return;
    group.userData._pfRefCounted = false;
    delete group.userData._pfCacheKey;
    const entry = templateCache.get(cacheKey);
    if (!entry) return;
    entry.refCount = Math.max(0, entry.refCount - 1);
    if (entry.refCount === 0) {
      evictTemplateEntry(entry);
    }
  }

  function acquireTemplate(glbUrl, fallbackUrl = '') {
    const cacheKey = glbUrl;
    let entry = templateCache.get(cacheKey);
    if (entry && !entry.disposed) {
      entry.refCount += 1;
      return { cacheKey, entry, promise: entry.promise };
    }

    entry = {
      key: cacheKey,
      glbUrl,
      fallbackUrl,
      promise: null,
      data: null,
      refCount: 1,
      disposed: false,
    };

    const finalizeLoaded = (gltf, resolve) => {
      if (entry.disposed || entry.refCount <= 0) {
        disposeObject3DDeep(gltf.scene, {
          disposeGeometry: true,
          disposeMaterial: true,
          disposeTextures: true,
        });
        gltf.scene.clear?.();
        if (templateCache.get(cacheKey) === entry) {
          templateCache.delete(cacheKey);
        }
        resolve(null);
        return;
      }
      let hasSkinnedMesh = false;
      gltf.scene.traverse((o) => {
        if (o.isSkinnedMesh) {
          hasSkinnedMesh = true;
          o.frustumCulled = false;
        }
      });
      const size = new THREE.Vector3();
      const hasBounds = computeAccurateBounds(gltf.scene, _tmpBox);
      if (hasBounds) _tmpBox.getSize(size);
      entry.data = {
        scene: gltf.scene,
        hasSkinnedMesh,
        hasAnimations: Boolean(gltf.animations?.length),
        animations: Array.isArray(gltf.animations) ? gltf.animations : [],
        rawSize: {
          x: Math.max(0.05, size.x || 1),
          y: Math.max(0.05, size.y || 1),
          z: Math.max(0.05, size.z || 1),
        },
      };
      resolve(entry.data);
    };

    entry.promise = new Promise((resolve, reject) => {
      gltfLoader.load(
        glbUrl,
        (gltf) => finalizeLoaded(gltf, resolve),
        undefined,
        (err) => {
          if (entry.disposed || entry.refCount <= 0) {
            if (templateCache.get(cacheKey) === entry) templateCache.delete(cacheKey);
            resolve(null);
            return;
          }
          if (fallbackUrl && fallbackUrl !== glbUrl) {
            gltfLoader.load(
              fallbackUrl,
              (gltf) => finalizeLoaded(gltf, resolve),
              undefined,
              (err2) => {
                evictTemplateEntry(entry);
                reject(err2 || err);
              }
            );
            return;
          }
          evictTemplateEntry(entry);
          reject(err);
        }
      );
    });

    templateCache.set(cacheKey, entry);
    return { cacheKey, entry, promise: entry.promise };
  }

  /**
   * 获取当前打开主场景的包围盒尺寸（无场景则返回 null）
   */
  function getSceneSizeObj() {
    const modelRoot = getModelRoot?.();
    const modelBounds = getModelBounds?.();
    if (!modelRoot || !modelBounds || modelBounds.isEmpty()) return null;
    modelBounds.getSize(_tmpSize);
    return { x: _tmpSize.x, y: _tmpSize.y, z: _tmpSize.z };
  }

  function getSceneSpanValue() {
    const s = getSceneSizeObj();
    if (!s) return 10;
    return Math.max(s.x, s.y, s.z, 1);
  }

  /**
   * 计算与当前打开场景及资产类别相匹配的自动缩放比例
   */
  function computeSmartScale(rawSize, { assetClass = 'prop', forceFitRatio = 0 } = {}) {
    return computePolyforkSmartScale(rawSize, {
      assetClass,
      sceneSize: getSceneSizeObj(),
      forceFitRatio,
    });
  }

  /**
   * 从缓存模板克隆实例（带骨骼角色/动物使用 SkeletonUtils.clone 重绑骨骼），
   * 并将几何底部中心严格对齐到局部原点 (0,0,0)
   */
  function buildGroundedGroupFromTemplate(template, ownerGroup) {
    const inner = template.hasSkinnedMesh
      ? SkeletonUtils.clone(template.scene)
      : template.scene.clone(true);

    inner.traverse((o) => {
      if (!o.userData) o.userData = {};
      o.userData.polyforkRoot = ownerGroup;
      if (!o.isMesh) return;

      // 保留共享 geometry 引用（删除单个实例时不误释放其他副本；模板归零时统一深度释放）
      o.userData._pfSharedGeometry = true;
      if (o.material) {
        if (Array.isArray(o.material)) {
          o.material = o.material.map((m) => (m?.clone ? m.clone() : m));
        } else if (o.material.clone) {
          o.material = o.material.clone();
        }
      }
      o.castShadow = true;
      o.receiveShadow = true;

      if (o.isSkinnedMesh) {
        o.userData._pfOwnedSkeleton = true;
        // 强制使用 attached 绑定模式，确保移动/旋转/缩放父级 ownerGroup 时蒙皮顶点同步跟随
        if (o.bindMode !== 'attached') {
          o.bindMode = 'attached';
        }
        o.frustumCulled = false;
        if (o.skeleton) {
          // 防护：移除潜在空骨骼引用，避免更新矩阵时报错
          if (Array.isArray(o.skeleton.bones) && o.skeleton.bones.some((b) => !b)) {
            o.skeleton.bones = o.skeleton.bones.map((b) => b || o);
          }
          if (typeof o.skeleton.update === 'function') o.skeleton.update();
        }
        if (typeof o.computeBoundingBox === 'function') o.computeBoundingBox();
        if (typeof o.computeBoundingSphere === 'function') o.computeBoundingSphere();
      }
    });

    ownerGroup.userData.polyforkHasRig = Boolean(template.hasSkinnedMesh);
    ownerGroup.userData.polyforkHasAnim = Boolean(template.hasAnimations);
    ownerGroup.userData.polyforkAnimations = Array.isArray(template.animations) ? template.animations : [];

    if (computeAccurateBounds(inner, _tmpBox)) {
      _tmpBox.getCenter(_tmpCenter);
      inner.position.x -= _tmpCenter.x;
      inner.position.y -= _tmpBox.min.y;
      inner.position.z -= _tmpCenter.z;
    }

    ownerGroup.add(inner);
    syncAssetSkeletons(ownerGroup);
    return inner;
  }

  /**
   * 释放实例独有资源（含克隆出来的 Skeleton / boneTexture），并归还模板引用
   */
  function disposeInstance(group, { releaseCache = true } = {}) {
    if (!group) return;
    const disposedMats = new Set();
    const disposedGeos = new Set();
    const disposedTextures = new Set();
    const disposedSkeletons = new Set();
    group.traverse((o) => {
      if (o.isSkinnedMesh && o.userData?._pfOwnedSkeleton && o.skeleton && !disposedSkeletons.has(o.skeleton)) {
        disposedSkeletons.add(o.skeleton);
        if (o.skeleton.boneTexture) {
          disposeSingleTexture(o.skeleton.boneTexture, disposedTextures);
        }
        if (typeof o.skeleton.dispose === 'function') {
          o.skeleton.dispose();
        }
      }
      if (o.geometry && !o.userData?._pfSharedGeometry && !disposedGeos.has(o.geometry) && typeof o.geometry.dispose === 'function') {
        disposedGeos.add(o.geometry);
        o.geometry.dispose();
      }
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (!m || disposedMats.has(m)) return;
          disposedMats.add(m);
          disposeMaterialDeep(m, { disposeTextures: false, disposedTextures });
        });
      }
      if (o.userData) {
        delete o.userData.polyforkRoot;
        delete o.userData._pfSharedGeometry;
        delete o.userData._pfOwnedSkeleton;
        delete o.userData._origMat;
      }
    });
    if (releaseCache) {
      releaseTemplateRef(group);
    }
    if (group.userData) {
      delete group.userData.polyforkAnimations;
    }
    group.clear?.();
  }

  /**
   * 异步加载期间在落点显示的轻量占位线框
   */
  function buildLoadingPlaceholder(sizeM, scale, ownerGroup = null) {
    const holder = new THREE.Group();
    holder.name = 'polyfork_loading_placeholder';
    const w = Math.max(0.15, (sizeM?.x || 1) * scale);
    const h = Math.max(0.15, (sizeM?.y || 1) * scale);
    const d = Math.max(0.15, (sizeM?.z || 1) * scale);
    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff8326,
      wireframe: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = h / 2;
    if (ownerGroup) {
      mesh.userData.polyforkRoot = ownerGroup;
    }
    holder.add(mesh);
    return holder;
  }

  function clearDragPreview() {
    if (!dragPreview) return;
    scene.remove(dragPreview.group);
    disposeInstance(dragPreview.group);
    dragPreview = null;
  }

  function previewDrag(rawAsset, clientX, clientY) {
    if (!isPointOverViewport?.(clientX, clientY)) {
      if (dragPreview) dragPreview.group.visible = false;
      return false;
    }
    const asset = normalizePolyforkAsset(rawAsset);
    if (!asset) return false;

    const { scale } = computeSmartScale(asset.size_m, { assetClass: asset.class });
    const w = Math.max(0.12, asset.size_m.x * scale);
    const h = Math.max(0.12, asset.size_m.y * scale);
    const d = Math.max(0.12, asset.size_m.z * scale);
    const previewKey = `${asset.id}|${w.toFixed(2)}|${h.toFixed(2)}|${d.toFixed(2)}`;

    if (!dragPreview || dragPreview.key !== previewKey) {
      clearDragPreview();
      const group = new THREE.Group();
      group.name = 'polyfork_drag_preview';

      const boxGeo = new THREE.BoxGeometry(w, h, d);
      const boxMat = new THREE.MeshBasicMaterial({
        color: 0xff8326,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const boxMesh = new THREE.Mesh(boxGeo, boxMat);
      boxMesh.position.y = h / 2;
      group.add(boxMesh);

      const edgesGeo = new THREE.EdgesGeometry(boxGeo);
      const edgesMat = new THREE.LineBasicMaterial({
        color: 0xff9b4a,
        transparent: true,
        opacity: 0.9,
      });
      const edges = new THREE.LineSegments(edgesGeo, edgesMat);
      edges.position.y = h / 2;
      group.add(edges);

      const r = Math.max(0.25, Math.hypot(w, d) * 0.52);
      const ringGeo = new THREE.RingGeometry(r * 0.88, r, 36);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x3ee8a8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.name = 'pf_preview_ring';
      ring.position.y = 0.008;
      group.add(ring);

      scene.add(group);
      dragPreview = { key: previewKey, group };
    }

    const pt = raycastSceneDropPoint?.(clientX, clientY);
    if (!pt) {
      dragPreview.group.visible = false;
      return false;
    }
    const snappedGround = Math.abs(pt.y - (getHorizonGroundY?.() ?? 0)) <= 0.008;
    const ring = dragPreview.group.getObjectByName('pf_preview_ring');
    if (ring?.material?.color) {
      ring.material.color.setHex(snappedGround ? 0x3ee8a8 : 0xff8326);
    }
    dragPreview.group.position.copy(pt);
    dragPreview.group.rotation.y = Math.atan2(camera.position.x - pt.x, camera.position.z - pt.z);
    dragPreview.group.visible = true;
    return true;
  }

  function resolveFallbackDropPoint() {
    const horizonY = getHorizonGroundY?.() ?? 0;
    const modelRoot = getModelRoot?.();
    const modelBounds = getModelBounds?.();
    if (modelRoot && modelBounds && !modelBounds.isEmpty()) {
      const center = modelBounds.getCenter(_tmpVec);
      const supportY = findSupportGroundY?.(center.x, center.z, center.y + 1, 1.6) ?? horizonY;
      return new THREE.Vector3(center.x, supportY + SOLE_EPS, center.z);
    }
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const dist = Math.max(3, Math.min(12, camera.position.distanceTo(orbit.target) * 0.85));
    const pt = camera.position.clone().addScaledVector(dir, dist);
    pt.y = horizonY + SOLE_EPS;
    return pt;
  }

  function snapToGround(group, { force = true, silent = false } = {}) {
    if (!group) return false;
    const rawSize = group.userData?.polyforkRawSize || [1, 1, 1];
    const scaledH = Math.max(0.2, (Number(rawSize[1]) || 1) * (group.scale.y || 1));
    const horizonY = getHorizonGroundY?.() ?? 0;
    const supportY = findSupportGroundY?.(group.position.x, group.position.z, group.position.y, scaledH) ?? horizonY;
    const targetY = supportY + SOLE_EPS;
    const snapUp = Math.max(0.18, scaledH * 0.14);
    const snapDown = Math.max(0.28, scaledH * 0.24);
    if (force || (group.position.y >= targetY - snapDown && group.position.y <= targetY + snapUp)) {
      const changed = Math.abs(group.position.y - targetY) > 1e-4;
      group.position.y = targetY;
      if (force && changed && !silent) {
        flash?.(`已将「${group.userData?.polyforkTitle || '模型'}」吸附到地面`);
      }
      return true;
    }
    return false;
  }

  function adaptToScene(group, { ratio = -1, silent = false } = {}) {
    if (!group) return false;
    const beforeSnap = silent ? null : onBeforeMutate?.();
    const rawArr = group.userData?.polyforkRawSize || [1, 1, 1];
    const rawObj = { x: rawArr[0], y: rawArr[1], z: rawArr[2] };
    const assetClass = group.userData?.polyforkClass || 'prop';
    const { scale } = computeSmartScale(rawObj, { assetClass, forceFitRatio: ratio });
    const clamped = THREE.MathUtils.clamp(scale, 0.02, 40);
    group.scale.setScalar(clamped);
    group.userData.polyforkFitScale = clamped;
    snapToGround(group, { force: true, silent: true });
    syncAssetSkeletons(group);
    updateBoxHelper?.();
    markPreviewDirty?.();
    save();
    onStateChange?.();
    if (beforeSnap) onAfterMutate?.(`适配「${group.userData?.polyforkTitle || '模型'}」比例`, beforeSnap);
    if (!silent) {
      flash?.(`已适配「${group.userData?.polyforkTitle || '模型'}」至当前场景比例（×${clamped.toFixed(2)}）`);
    }
    return true;
  }

  function getAssetTransform(groupOrChild) {
    const group = findPolyforkRoot(groupOrChild) || groupOrChild;
    if (!group) return null;
    const eul = new THREE.Euler().setFromQuaternion(group.quaternion, 'YXZ');
    const toDeg = (r) => Number(THREE.MathUtils.radToDeg(r).toFixed(1));
    return {
      position: [
        Number(group.position.x.toFixed(3)),
        Number(group.position.y.toFixed(3)),
        Number(group.position.z.toFixed(3)),
      ],
      rotationDeg: [toDeg(eul.x), toDeg(eul.y), toDeg(eul.z)],
      scale: Number((group.scale.x || 1).toFixed(3)),
      fitScale: Number((group.userData?.polyforkFitScale || group.scale.x || 1).toFixed(3)),
      sceneSpan: Number(getSceneSpanValue().toFixed(2)),
    };
  }

  function setAssetTransform(groupOrChild, partial = {}, { save: shouldSave = false, silent = true } = {}) {
    const group = findPolyforkRoot(groupOrChild) || groupOrChild;
    if (!group) return false;
    if (Array.isArray(partial.position)) {
      const [x, y, z] = partial.position;
      if (Number.isFinite(Number(x))) group.position.x = Number(x);
      if (Number.isFinite(Number(y))) group.position.y = Number(y);
      if (Number.isFinite(Number(z))) group.position.z = Number(z);
    }
    if (Array.isArray(partial.rotationDeg)) {
      const cur = new THREE.Euler().setFromQuaternion(group.quaternion, 'YXZ');
      const [rx, ry, rz] = partial.rotationDeg;
      if (Number.isFinite(Number(rx))) cur.x = THREE.MathUtils.degToRad(Number(rx));
      if (Number.isFinite(Number(ry))) cur.y = THREE.MathUtils.degToRad(Number(ry));
      if (Number.isFinite(Number(rz))) cur.z = THREE.MathUtils.degToRad(Number(rz));
      group.quaternion.setFromEuler(cur);
    }
    if (partial.scale !== undefined && Number.isFinite(Number(partial.scale))) {
      const s = THREE.MathUtils.clamp(Number(partial.scale), 0.02, 50);
      group.scale.setScalar(s);
    }
    syncAssetSkeletons(group);
    updateBoxHelper?.();
    markPreviewDirty?.();
    if (shouldSave) save();
    if (!silent) onStateChange?.();
    return true;
  }

  function resetAssetTransform(groupOrChild, { silent = false } = {}) {
    const group = findPolyforkRoot(groupOrChild) || groupOrChild;
    if (!group) return false;
    const beforeSnap = silent ? null : onBeforeMutate?.();
    const fitScale = Math.max(0.02, Number(group.userData?.polyforkFitScale) || 1);
    const initYaw = Number.isFinite(group.userData?.polyforkInitialYaw)
      ? group.userData.polyforkInitialYaw
      : 0;
    group.quaternion.setFromEuler(new THREE.Euler(0, initYaw, 0, 'YXZ'));
    group.scale.setScalar(fitScale);
    snapToGround(group, { force: true, silent: true });
    syncAssetSkeletons(group);
    updateBoxHelper?.();
    markPreviewDirty?.();
    save();
    onStateChange?.();
    if (beforeSnap) onAfterMutate?.(`重置「${group.userData?.polyforkTitle || '模型'}」变换`, beforeSnap);
    if (!silent) flash?.(`已重置「${group.userData?.polyforkTitle || '模型'}」的旋转与缩放`);
    return true;
  }

  function createAssetGroupRecord(asset, seq, pt, initialScale) {
    const group = new THREE.Group();
    const instanceId = `pf_${Date.now()}_${seq}`;
    const initialYaw = Math.atan2(camera.position.x - pt.x, camera.position.z - pt.z);
    group.name = `polyfork_${asset.id}_${seq}`;
    group.position.copy(pt);
    group.rotation.y = initialYaw;
    group.scale.setScalar(initialScale);

    group.userData.isPolyforkAsset = true;
    group.userData.polyforkInstanceId = instanceId;
    group.userData.polyforkSeq = seq;
    group.userData.polyforkAssetId = asset.id;
    group.userData.polyforkTitle = asset.title;
    group.userData.polyforkLabel = `${asset.title} #${seq}`;
    group.userData.polyforkClass = asset.class || 'prop';
    group.userData.polyforkGlbUrl = asset.glbUrl;
    group.userData.polyforkPreviewGlbUrl = asset.previewGlbUrl || '';
    group.userData.polyforkThumbnail = asset.thumbnail || '';
    group.userData.polyforkPage = asset.page || '';
    group.userData.polyforkTriangles = asset.triangles || 0;
    group.userData.polyforkRawSize = [asset.size_m.x, asset.size_m.y, asset.size_m.z];
    group.userData.polyforkFitScale = initialScale;
    group.userData.polyforkInitialYaw = initialYaw;
    group.userData.polyforkLoading = true;
    return group;
  }

  async function dropAsset(rawAsset, clientX, clientY) {
    const fromDrag = clientX != null && clientY != null;
    clearDragPreview();
    if (fromDrag && !isPointOverViewport?.(clientX, clientY)) {
      return null;
    }
    const asset = normalizePolyforkAsset(rawAsset);
    if (!asset) return null;

    const pt = fromDrag
      ? (raycastSceneDropPoint?.(clientX, clientY) || resolveFallbackDropPoint())
      : resolveFallbackDropPoint();
    if (!pt) return null;

    const beforeDropSnap = onBeforeMutate?.();
    const seq = nextSeq++;
    const { scale: smartScale, reason } = computeSmartScale(asset.size_m, { assetClass: asset.class });
    const group = createAssetGroupRecord(asset, seq, pt, smartScale);
    const placeholder = buildLoadingPlaceholder(asset.size_m, 1, group);
    group.add(placeholder);

    const { cacheKey, promise } = acquireTemplate(asset.glbUrl, asset.previewGlbUrl);
    group.userData._pfCacheKey = cacheKey;
    group.userData._pfRefCounted = true;

    root.add(group);
    items.push(group);
    onStateChange?.();
    markPreviewDirty?.();
    flash?.(`正在载入 ${asset.title}…`);

    try {
      const template = await promise;
      // 若加载过程中已被删除或缓存已取消，直接清理返回
      if (!template || !items.includes(group)) {
        if (items.includes(group)) {
          removeAsset(group, { silent: true });
        }
        return null;
      }
      group.remove(placeholder);
      disposeInstance(placeholder, { releaseCache: false });

      group.userData.polyforkRawSize = [template.rawSize.x, template.rawSize.y, template.rawSize.z];
      const finalFit = computeSmartScale(template.rawSize, { assetClass: asset.class });
      group.scale.setScalar(finalFit.scale);
      group.userData.polyforkFitScale = finalFit.scale;
      group.userData.polyforkLoading = false;

      buildGroundedGroupFromTemplate(template, group);
      snapToGround(group, { force: true, silent: true });

      selectTarget?.(group);
      if (getTransformMode?.() === 'select') {
        setTransformMode?.('translate');
      }
      updateBoxHelper?.();
      markPreviewDirty?.();
      save();
      onStateChange?.();
      if (beforeDropSnap) onAfterMutate?.(`添加「${group.userData.polyforkLabel}」`, beforeDropSnap);

      const scaleNote = finalFit.reason === 'fit-down'
        ? `（已自动缩小适配 ×${finalFit.scale.toFixed(2)}）`
        : finalFit.reason === 'fit-up'
          ? `（已自动放大适配 ×${finalFit.scale.toFixed(2)}）`
          : (reason !== 'natural' ? `（已适配比例）` : '');
      flash?.(`已放入 ${group.userData.polyforkLabel}${scaleNote} · G移动 / R旋转 / S缩放`);
      return group;
    } catch (err) {
      console.error('Polyfork 模型加载失败:', asset.id, err);
      removeAsset(group, { silent: true });
      flash?.(`加载失败：${asset.title}（请检查网络或稍后重试）`);
      return null;
    }
  }

  function removeAsset(groupOrChild, { silent = false } = {}) {
    const group = findPolyforkRoot(groupOrChild) || groupOrChild;
    if (!group) return false;
    const idx = items.indexOf(group);
    if (idx < 0) return false;
    const label = group.userData?.polyforkLabel || group.userData?.polyforkTitle || group.name;
    const beforeSnap = silent ? null : onBeforeMutate?.();
    const sel = getSelectedObject?.();
    const shouldDeselect = Boolean(sel && isSelfOrDescendant(sel, group));

    items.splice(idx, 1);
    root.remove(group);
    disposeInstance(group, { releaseCache: true });

    if (shouldDeselect) {
      selectTarget?.(null);
    } else {
      updateBoxHelper?.();
    }
    onTargetRemoved?.(group);
    markPreviewDirty?.();
    save();
    onStateChange?.();
    if (beforeSnap) onAfterMutate?.(`删除「${label}」`, beforeSnap);
    if (!silent) flash?.(`已删除 ${label}`);
    return true;
  }

  function clearAll({ silent = false, skipSave = false } = {}) {
    clearDragPreview();
    if (!items.length) {
      // 确保没有任何孤立模板缓存残留
      for (const entry of [...templateCache.values()]) {
        if (entry.refCount <= 0) evictTemplateEntry(entry);
      }
      if (!skipSave) save();
      return;
    }
    const beforeSnap = silent ? null : onBeforeMutate?.();
    const sel = getSelectedObject?.();
    const removed = items.splice(0, items.length);
    const shouldDeselect = Boolean(sel && removed.some((g) => isSelfOrDescendant(sel, g)));

    for (let i = 0; i < removed.length; i += 1) {
      const g = removed[i];
      root.remove(g);
      disposeInstance(g, { releaseCache: true });
    }
    // 防护：清理任何未归零或孤立缓存条目
    for (const entry of [...templateCache.values()]) {
      if (entry.refCount <= 0) evictTemplateEntry(entry);
    }

    if (shouldDeselect) {
      selectTarget?.(null);
    } else {
      updateBoxHelper?.();
    }
    removed.forEach((g) => onTargetRemoved?.(g));
    markPreviewDirty?.();
    if (!skipSave) save();
    onStateChange?.();
    if (beforeSnap) onAfterMutate?.('清空 Polyfork 模型', beforeSnap);
    if (!silent) flash?.('已清空场景中的全部 Polyfork 模型');
  }

  function serialize() {
    return items
      .filter((g) => !g.userData?.polyforkLoading)
      .map((g) => ({
        id: g.userData.polyforkAssetId,
        seq: g.userData.polyforkSeq,
        title: g.userData.polyforkTitle,
        label: g.userData.polyforkLabel,
        class: g.userData.polyforkClass,
        glbUrl: g.userData.polyforkGlbUrl,
        previewGlbUrl: g.userData.polyforkPreviewGlbUrl || '',
        thumbnail: g.userData.polyforkThumbnail || '',
        page: g.userData.polyforkPage || '',
        triangles: g.userData.polyforkTriangles || 0,
        size_m: {
          x: g.userData.polyforkRawSize?.[0] || 1,
          y: g.userData.polyforkRawSize?.[1] || 1,
          z: g.userData.polyforkRawSize?.[2] || 1,
        },
        position: g.position.toArray(),
        quaternion: g.quaternion.toArray(),
        scale: g.scale.toArray(),
        fitScale: Number(g.userData.polyforkFitScale) || g.scale.x || 1,
        initialYaw: Number.isFinite(g.userData.polyforkInitialYaw) ? g.userData.polyforkInitialYaw : 0,
      }));
  }

  function save(key = activeModelKey) {
    try {
      const storageKey = `${POLYFORK_STORAGE_PREFIX}${key || 'default'}`;
      const list = serialize();
      if (list.length) {
        localStorage.setItem(storageKey, JSON.stringify(list));
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch {
      // 忽略存储受限场景
    }
  }

  function restore(list, { silent = true, skipSave = false } = {}) {
    const incoming = Array.isArray(list) ? list : [];
    if (!incoming.length) {
      clearAll({ silent: true, skipSave: true });
      if (!skipSave) save();
      return 0;
    }

    const keyOfEntry = (entry, idx) => {
      const asset = normalizePolyforkAsset(entry);
      if (!asset) return '';
      const seq = Number(entry.seq) || (idx + 1);
      return `${asset.id}:${seq}`;
    };
    const keyOfGroup = (g) => `${g.userData?.polyforkAssetId}:${g.userData?.polyforkSeq}`;

    const incomingKeys = new Set();
    incoming.forEach((entry, idx) => {
      const k = keyOfEntry(entry, idx);
      if (k) incomingKeys.add(k);
    });

    // 移除不在快照中的实例
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const g = items[i];
      if (!incomingKeys.has(keyOfGroup(g))) {
        items.splice(i, 1);
        root.remove(g);
        onTargetRemoved?.(g);
        disposeInstance(g, { releaseCache: true });
      }
    }

    const existingMap = new Map();
    items.forEach((g) => existingMap.set(keyOfGroup(g), g));

    let maxSeq = 0;
    let restoredCount = 0;
    incoming.forEach((entry, idx) => {
      const asset = normalizePolyforkAsset(entry);
      if (!asset || !Array.isArray(entry.position)) return;
      const seq = Number(entry.seq) || (idx + 1);
      if (seq > maxSeq) maxSeq = seq;
      const key = `${asset.id}:${seq}`;
      const existing = existingMap.get(key);

      if (existing) {
        existing.position.fromArray(entry.position);
        if (Array.isArray(entry.quaternion) && entry.quaternion.length === 4) {
          existing.quaternion.fromArray(entry.quaternion);
        }
        if (Array.isArray(entry.scale) && entry.scale.length === 3) {
          existing.scale.fromArray(entry.scale);
        }
        if (entry.label) existing.userData.polyforkLabel = entry.label;
        existing.userData.polyforkFitScale = Math.max(0.02, Number(entry.fitScale) || existing.scale.x || 1);
        if (Number.isFinite(Number(entry.initialYaw))) {
          existing.userData.polyforkInitialYaw = Number(entry.initialYaw);
        }
        existing.updateMatrixWorld(true);
        syncAssetSkeletons(existing);
        restoredCount += 1;
        return;
      }

      const initScale = Array.isArray(entry.scale) && entry.scale.length === 3 ? entry.scale[0] : 1;
      const pt = new THREE.Vector3().fromArray(entry.position);
      const group = createAssetGroupRecord(asset, seq, pt, Math.max(0.02, Number(initScale) || 1));
      if (entry.label) group.userData.polyforkLabel = entry.label;
      if (Array.isArray(entry.quaternion) && entry.quaternion.length === 4) {
        group.quaternion.fromArray(entry.quaternion);
      }
      if (Array.isArray(entry.scale) && entry.scale.length === 3) {
        group.scale.fromArray(entry.scale);
      }
      group.userData.polyforkFitScale = Math.max(0.02, Number(entry.fitScale) || group.scale.x || 1);
      if (Number.isFinite(Number(entry.initialYaw))) {
        group.userData.polyforkInitialYaw = Number(entry.initialYaw);
      }
      const placeholder = buildLoadingPlaceholder(asset.size_m, 1, group);
      group.add(placeholder);

      const { cacheKey, promise } = acquireTemplate(asset.glbUrl, asset.previewGlbUrl);
      group.userData._pfCacheKey = cacheKey;
      group.userData._pfRefCounted = true;

      root.add(group);
      items.push(group);
      restoredCount += 1;

      promise
        .then((template) => {
          if (!template || !items.includes(group)) return;
          group.remove(placeholder);
          disposeInstance(placeholder, { releaseCache: false });
          group.userData.polyforkRawSize = [template.rawSize.x, template.rawSize.y, template.rawSize.z];
          group.userData.polyforkLoading = false;
          buildGroundedGroupFromTemplate(template, group);
          markPreviewDirty?.();
          onStateChange?.();
        })
        .catch(() => {
          if (!items.includes(group)) return;
          removeAsset(group, { silent: true });
        });
    });

    nextSeq = Math.max(nextSeq, maxSeq + 1);
    markPreviewDirty?.();
    onStateChange?.();
    if (!skipSave) save();
    if (!silent && restoredCount) {
      flash?.(`已恢复 ${restoredCount} 个 Polyfork 模型`);
    }
    return restoredCount;
  }

  function load(key = 'default') {
    activeModelKey = key || 'default';
    const storageKey = `${POLYFORK_STORAGE_PREFIX}${activeModelKey}`;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return restore(parsed, { silent: true, skipSave: true });
        }
        localStorage.removeItem(storageKey);
      }
    } catch {
      localStorage.removeItem(storageKey);
    }
    clearAll({ silent: true, skipSave: true });
    return 0;
  }

  function getPlacedSummary() {
    const sel = getSelectedObject?.();
    const selRoot = sel ? findPolyforkRoot(sel) : null;
    const sceneSpan = Number(getSceneSpanValue().toFixed(2));
    return items.map((g) => ({
      id: g.userData.polyforkInstanceId,
      assetId: g.userData.polyforkAssetId,
      label: g.userData.polyforkLabel || g.userData.polyforkTitle,
      title: g.userData.polyforkTitle,
      assetClass: g.userData.polyforkClass || 'prop',
      thumbnail: g.userData.polyforkThumbnail || '',
      loading: Boolean(g.userData.polyforkLoading),
      selected: selRoot === g,
      scale: Number((g.scale.x || 1).toFixed(2)),
      sceneSpan,
      transform: getAssetTransform(g),
      group: g,
    }));
  }

  return {
    root,
    items,
    findPolyforkRoot,
    syncAssetSkeletons,
    clearDragPreview,
    previewDrag,
    dropAsset,
    adaptToScene,
    snapToGround,
    getAssetTransform,
    setAssetTransform,
    resetAssetTransform,
    removeAsset,
    clearAll,
    serialize,
    restore,
    save,
    load,
    getPlacedSummary,
    getCount: () => items.length,
    getCacheSize: () => templateCache.size,
    getActiveModelKey: () => activeModelKey,
    dispose() {
      clearDragPreview();
      clearAll({ silent: true, skipSave: true });
      for (const entry of [...templateCache.values()]) {
        evictTemplateEntry(entry);
      }
      templateCache.clear();
      scene.remove(root);
    },
  };
}
