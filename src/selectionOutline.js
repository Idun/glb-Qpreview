/**
 * Blender 风格选中物体轮廓描边（统一橘色外轮廓 + 原点小圆点）
 * - 支持单个 GLB 网格、多部件人物模型（摆放人物 / 走动人物 / 白模 / 机器人）
 * - 多部件人物自动合并为一个干净的外轮廓，不产生内部重叠杂线
 * - 直接绘制于最终画面之上，不受 ACES 色调映射冲淡，不进入截图/缩略图
 */

const OUTLINE_LAYER = 31;

function isTreeVisible(obj) {
  let cur = obj;
  while (cur) {
    if (cur.visible === false) return false;
    cur = cur.parent;
  }
  return true;
}

export function createSelectionOutline({ THREE, renderer, scene, camera }) {
  const _drawSize = new THREE.Vector2(1, 1);
  renderer.getDrawingBufferSize(_drawSize);

  const maskRT = new THREE.WebGLRenderTarget(
    Math.max(1, _drawSize.x),
    Math.max(1, _drawSize.y),
    {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    }
  );

  const maskMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    fog: false,
    toneMapped: false,
  });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NormalBlending,
    uniforms: {
      tMask: { value: maskRT.texture },
      uTexel: { value: new THREE.Vector2(1 / Math.max(1, _drawSize.x), 1 / Math.max(1, _drawSize.y)) },
      uThickness: { value: 2.1 },
      uColor: { value: new THREE.Color().setRGB(1.0, 0.549, 0.141, THREE.LinearSRGBColorSpace) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMask;
      uniform vec2 uTexel;
      uniform float uThickness;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float c = texture2D(tMask, vUv).a;
        if (c >= 0.92) discard;

        // 16 方向圆形邻域采样，生成精细锐利的橘色外轮廓
        float maxA = 0.0;
        const int SAMPLES = 16;
        for (int i = 0; i < SAMPLES; i++) {
          float ang = 6.28318530718 * float(i) / float(SAMPLES);
          vec2 dir = vec2(cos(ang), sin(ang));
          float s1 = texture2D(tMask, vUv + dir * uTexel * uThickness).a;
          float s2 = texture2D(tMask, vUv + dir * uTexel * (uThickness * 0.58)).a;
          maxA = max(maxA, max(s1, s2));
        }

        // 精细外轮廓 + 轻度抗锯齿
        float outer = smoothstep(0.32, 0.78, maxA) * (1.0 - smoothstep(0.62, 0.96, c));
        if (outer < 0.04) discard;
        gl_FragColor = vec4(uColor, outer);
      }
    `,
  });

  const quadMesh = new THREE.Mesh(quadGeo, quadMat);
  quadMesh.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quadMesh);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Blender 风格中心原点小圆点（橘点 + 黑描边）
  const originDot = document.createElement('div');
  originDot.id = 'selectionOriginDot';
  originDot.className = 'selection-origin-dot hidden';
  originDot.setAttribute('aria-hidden', 'true');
  document.body.appendChild(originDot);

  const _prevClearColor = new THREE.Color();
  const _box = new THREE.Box3();
  const _center = new THREE.Vector3();
  const _proj = new THREE.Vector3();
  let suppressed = false;

  function ensureSize() {
    renderer.getDrawingBufferSize(_drawSize);
    const w = Math.max(1, _drawSize.x);
    const h = Math.max(1, _drawSize.y);
    if (maskRT.width !== w || maskRT.height !== h) {
      maskRT.setSize(w, h);
    }
    const pr = Math.max(1, renderer.getPixelRatio ? renderer.getPixelRatio() : 1);
    quadMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    quadMat.uniforms.uThickness.value = 1.05 * Math.min(pr, 1.45);
  }

  function updateOriginDot(target) {
    if (suppressed || !target || !isTreeVisible(target)) {
      originDot.classList.add('hidden');
      return;
    }
    target.updateMatrixWorld(true);
    _box.setFromObject(target);
    if (_box.isEmpty()) {
      target.getWorldPosition(_center);
    } else {
      _box.getCenter(_center);
    }
    _proj.copy(_center).project(camera);
    if (_proj.z < -1 || _proj.z > 1 || _proj.x < -1.05 || _proj.x > 1.05 || _proj.y < -1.05 || _proj.y > 1.05) {
      originDot.classList.add('hidden');
      return;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    const sx = rect.left + (_proj.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-_proj.y * 0.5 + 0.5) * rect.height;
    originDot.style.left = `${Math.round(sx)}px`;
    originDot.style.top = `${Math.round(sy)}px`;
    originDot.classList.remove('hidden');
  }

  function render(target) {
    if (suppressed || !target || !isTreeVisible(target)) {
      originDot.classList.add('hidden');
      return;
    }

    // 收集目标及其子级中所有可见网格（多部件人物会自然合并为单一外轮廓）
    const meshes = [];
    target.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.__jointGizmoAxis) return;
      if (!isTreeVisible(o)) return;
      meshes.push(o);
    });
    if (!meshes.length) {
      originDot.classList.add('hidden');
      return;
    }

    ensureSize();

    // 仅给目标网格临时开启专用层，零克隆且不影响骨骼/实例/矩阵
    for (let i = 0; i < meshes.length; i += 1) {
      meshes[i].layers.enable(OUTLINE_LAYER);
    }

    const prevRT = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;
    const prevFog = scene.fog;
    const prevAutoClear = renderer.autoClear;
    const prevTone = renderer.toneMapping;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevCamMask = camera.layers.mask;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(_prevClearColor);

    try {
      scene.overrideMaterial = maskMat;
      scene.background = null;
      scene.fog = null;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = true;
      camera.layers.set(OUTLINE_LAYER);

      renderer.setRenderTarget(maskRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);

      // 切回主缓冲，直接叠加锐利橘色外轮廓
      renderer.setRenderTarget(prevRT);
      renderer.autoClear = false;
      renderer.render(quadScene, quadCam);
    } finally {
      for (let i = 0; i < meshes.length; i += 1) {
        meshes[i].layers.disable(OUTLINE_LAYER);
      }
      camera.layers.mask = prevCamMask;
      scene.overrideMaterial = prevOverride;
      scene.background = prevBg;
      scene.fog = prevFog;
      renderer.toneMapping = prevTone;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.autoClear = prevAutoClear;
      renderer.setClearColor(_prevClearColor, prevClearAlpha);
      renderer.setRenderTarget(prevRT);
    }

    updateOriginDot(target);
  }

  return {
    render,
    setSuppressed(val) {
      suppressed = Boolean(val);
      if (suppressed) originDot.classList.add('hidden');
    },
    hideOriginDot() {
      originDot.classList.add('hidden');
    },
    dispose() {
      maskRT.dispose();
      maskMat.dispose();
      quadGeo.dispose();
      quadMat.dispose();
      originDot.remove();
    },
  };
}
