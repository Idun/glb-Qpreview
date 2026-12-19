/* ============================================================
 * 天空与天气系统（晴天 / 黄昏 / 阴天 / 雨天 / 雪天）
 * - 为雨天和雪天提供实时 3D 粒子与大气雾效，不影响模型包围盒
 * ==========================================================*/

export const SKY_PRESETS = {
  clear:    { turbidity: 2,  rayleigh: 1.0,  mieCoefficient: 0.005, mieDirectionalG: 0.80, weather: 'none' },
  golden:   { turbidity: 8,  rayleigh: 2.2,  mieCoefficient: 0.008, mieDirectionalG: 0.86, weather: 'none' },
  overcast: { turbidity: 14, rayleigh: 0.5,  mieCoefficient: 0.012, mieDirectionalG: 0.70, weather: 'none' },
  rain:     { turbidity: 16, rayleigh: 0.25, mieCoefficient: 0.018, mieDirectionalG: 0.60, weather: 'rain', fogColor: 0x3b4654, fogDensity: 0.012 },
  snow:     { turbidity: 11, rayleigh: 0.42, mieCoefficient: 0.024, mieDirectionalG: 0.55, weather: 'snow', fogColor: 0xbfc9d4, fogDensity: 0.010 },
};

function createSnowflakeTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.55, 'rgba(240, 246, 255, 0.75)');
  g.addColorStop(1, 'rgba(240, 246, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createWeatherSystem({ THREE, scene }) {
  const root = new THREE.Group();
  root.name = 'weather_system';
  scene.add(root);

  let mode = 'none';
  let elapsed = 0;
  let volumeCenter = new THREE.Vector3(0, 0, 0);
  let volumeSpan = 24;
  let volumeHeight = 16;
  let baseY = -1;

  // 雨滴几何（垂直细线段）
  const RAIN_COUNT = 1200;
  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  const rainSpeeds = new Float32Array(RAIN_COUNT);
  const rainLengths = new Float32Array(RAIN_COUNT);

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xc2d6ea,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const rainMesh = new THREE.LineSegments(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  root.add(rainMesh);

  // 雪花几何（柔和圆点精灵）
  const SNOW_COUNT = 900;
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowSpeeds = new Float32Array(SNOW_COUNT);
  const snowPhases = new Float32Array(SNOW_COUNT);

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowTex = createSnowflakeTexture(THREE);
  const snowMat = new THREE.PointsMaterial({
    color: 0xf4f8ff,
    map: snowTex,
    size: 0.14,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const snowMesh = new THREE.Points(snowGeo, snowMat);
  snowMesh.frustumCulled = false;
  snowMesh.visible = false;
  root.add(snowMesh);

  function seedParticles() {
    const half = volumeSpan * 0.5;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const x = volumeCenter.x + (Math.random() - 0.5) * volumeSpan;
      const y = baseY + Math.random() * volumeHeight;
      const z = volumeCenter.z + (Math.random() - 0.5) * volumeSpan;
      const len = 0.35 + Math.random() * 0.45;
      rainLengths[i] = len;
      rainSpeeds[i] = 15 + Math.random() * 7;

      const idx = i * 6;
      rainPositions[idx] = x;
      rainPositions[idx + 1] = y;
      rainPositions[idx + 2] = z;
      rainPositions[idx + 3] = x - 0.04;
      rainPositions[idx + 4] = y + len;
      rainPositions[idx + 5] = z;
    }
    rainGeo.attributes.position.needsUpdate = true;

    for (let i = 0; i < SNOW_COUNT; i++) {
      const idx = i * 3;
      snowPositions[idx] = volumeCenter.x + (Math.random() - 0.5) * volumeSpan;
      snowPositions[idx + 1] = baseY + Math.random() * volumeHeight;
      snowPositions[idx + 2] = volumeCenter.z + (Math.random() - 0.5) * volumeSpan;
      snowSpeeds[i] = 1.1 + Math.random() * 1.4;
      snowPhases[i] = Math.random() * Math.PI * 2;
      if (half <= 0) snowPositions[idx] = 0;
    }
    snowGeo.attributes.position.needsUpdate = true;
  }

  seedParticles();

  function syncBounds(modelBounds) {
    if (!modelBounds || modelBounds.isEmpty()) {
      volumeCenter.set(0, 0, 0);
      volumeSpan = 24;
      volumeHeight = 16;
      baseY = -1;
    } else {
      const size = modelBounds.getSize(new THREE.Vector3());
      const center = modelBounds.getCenter(new THREE.Vector3());
      volumeCenter.copy(center);
      const horiz = Math.max(size.x, size.z, 6);
      volumeSpan = Math.min(90, Math.max(18, horiz * 2.2));
      volumeHeight = Math.min(48, Math.max(12, size.y * 2.6));
      baseY = modelBounds.min.y - 0.5;
      snowMat.size = THREE.MathUtils.clamp(volumeSpan * 0.0065, 0.09, 0.28);
    }
    seedParticles();
  }

  function applyPreset(skyPresetKey, skyVisible = true, fogAllowed = true) {
    const preset = SKY_PRESETS[skyPresetKey] || SKY_PRESETS.clear;
    mode = skyVisible ? (preset.weather || 'none') : 'none';

    rainMesh.visible = mode === 'rain';
    snowMesh.visible = mode === 'snow';

    if (mode !== 'none' && fogAllowed && preset.fogColor) {
      scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
    } else {
      scene.fog = null;
    }
  }

  function update(dt) {
    if (mode === 'none') return;
    elapsed += dt;
    const topY = baseY + volumeHeight;

    if (mode === 'rain') {
      const windX = -1.6 * dt;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const idx = i * 6;
        let x = rainPositions[idx] + windX;
        let y = rainPositions[idx + 1] - rainSpeeds[i] * dt;
        let z = rainPositions[idx + 2];
        if (y < baseY) {
          x = volumeCenter.x + (Math.random() - 0.5) * volumeSpan;
          y = topY - Math.random() * 1.5;
          z = volumeCenter.z + (Math.random() - 0.5) * volumeSpan;
        }
        const len = rainLengths[i];
        rainPositions[idx] = x;
        rainPositions[idx + 1] = y;
        rainPositions[idx + 2] = z;
        rainPositions[idx + 3] = x + 0.05;
        rainPositions[idx + 4] = y + len;
        rainPositions[idx + 5] = z;
      }
      rainGeo.attributes.position.needsUpdate = true;
    } else if (mode === 'snow') {
      for (let i = 0; i < SNOW_COUNT; i++) {
        const idx = i * 3;
        const ph = snowPhases[i];
        let x = snowPositions[idx] + Math.sin(elapsed * 1.2 + ph) * 0.42 * dt;
        let y = snowPositions[idx + 1] - snowSpeeds[i] * dt;
        let z = snowPositions[idx + 2] + Math.cos(elapsed * 0.9 + ph) * 0.32 * dt;
        if (y < baseY) {
          x = volumeCenter.x + (Math.random() - 0.5) * volumeSpan;
          y = topY - Math.random() * 1.0;
          z = volumeCenter.z + (Math.random() - 0.5) * volumeSpan;
        }
        snowPositions[idx] = x;
        snowPositions[idx + 1] = y;
        snowPositions[idx + 2] = z;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }
  }

  return {
    root,
    applyPreset,
    syncBounds,
    update,
  };
}
