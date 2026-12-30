/* ============================================================
   CRASH CITY — Material-Lab: Studie-Seite für Texturen + Schaden
   made by epsimc
   ============================================================ */
(function () {
  'use strict';
  var THREE = window.THREE;
  var TEX = window.TEX;
  var CAR = window.CAR;

  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

  var night = false;
  scene.fog = new THREE.Fog(0x0c1226, 30, 160);
  scene.background = null;
  var skyMesh = new THREE.Mesh(new THREE.SphereGeometry(200, 24, 16), TEX.skyMaterial(false));
  scene.add(skyMesh);

  /* ===== IBL/Environment: PMREM aus einer Mini-Env-Szene (Himmel+Boden) =====
     Gibt Lack/Glas/Felgen echte Reflexionen → Realitäts-Schub ohne externe HDR. */
  function buildEnv() {
    var envScene = new THREE.Scene();
    var sky = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), TEX.skyMaterial(night));
    envScene.add(sky);
    var gnd = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
      new THREE.MeshBasicMaterial({ color: night ? 0x0a0c12 : 0x3a3d42 }));
    gnd.rotation.x = -Math.PI / 2;
    gnd.position.y = -2;
    envScene.add(gnd);
    var pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    var rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    return rt.texture;
  }
  scene.environment = buildEnv();

  /* Licht */
  var hemi = new THREE.HemisphereLight(0x9db4ff, 0x2a2620, 0.75);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xfff2dc, 1.5);
  sun.position.set(18, 30, 12);
  scene.add(sun);
  var rim = new THREE.DirectionalLight(0x37c8ff, 0.5);
  rim.position.set(-20, 8, -14);
  scene.add(rim);

  /* Boden: Asphalt-Platte + Betonränder */
  var asphalt = TEX.asphaltMaps(512, 1234, false);
  [asphalt.map, asphalt.roughnessMap, asphalt.bumpMap].forEach(function (t) { t.repeat.set(24, 24); });
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({
      map: asphalt.map, roughnessMap: asphalt.roughnessMap, bumpMap: asphalt.bumpMap,
      bumpScale: 0.35, metalness: 0.05, roughness: 1.0
    }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  /* Straßenmarkierung */
  var stripes = new THREE.Mesh(new THREE.PlaneGeometry(8, 240),
    new THREE.MeshStandardMaterial({ map: TEX.roadStripes('lane', false), transparent: true, depthWrite: false }));
  stripes.rotation.x = -Math.PI / 2;
  stripes.position.y = 0.012;
  scene.add(stripes);

  /* Fassaden im Hintergrund (Nacht-Studie) */
  var facades = [];
  for (var f = 0; f < 6; f++) {
    var bld = new THREE.Mesh(new THREE.BoxGeometry(10, 18 + f * 3, 10), TEX.facadeMaterial(f, false));
    bld.position.set(-45 + f * 18, (18 + f * 3) / 2, -55);
    scene.add(bld);
    facades.push(bld);
  }

  /* ===== Die 4 Studien-Autos: Stage 0..3 nebeneinander ===== */
  var cars = [];
  var stageColors = [0xc01818, 0x1868c0, 0x18a048, 0xe0a010];
  for (var s = 0; s < 4; s++) {
    var car = CAR.buildCar({ paint: stageColors[s], L: 4.4, W: 1.9, H: 0.62, wheelR: 0.34, spoke: s === 2 ? 0xd0d4dc : 0x14151a, number: s + 1, liveryColor: s === 1 ? 0xff6a00 : 0xf2c400 });
    car.position.set(-10.5 + s * 7, 0.62, 0);
    car.rotation.y = Math.PI * 0.06 * (s - 1.5);
    CAR.applyDamageStage(car, s, s + 1);
    scene.add(car);
    cars.push(car);
    /* Kontakt-Schatten-Blob */
    var sh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(car.position.x, 0.015, car.position.z);
    scene.add(sh);
  }

  /* ===== Textur-Grid (Schwebe-Platten, umschaltbar) ===== */
  var texGrid = new THREE.Group();
  texGrid.visible = false;
  scene.add(texGrid);
  var gridDefs = [
    ['Asphalt', TEX.asphaltMaps(256, 7, false).map],
    ['Asphalt Nacht', TEX.asphaltMaps(256, 7, true).map],
    ['Lack-Flake', null],
    ['Glas', null],
    ['Reifen', TEX.tireMaps().map],
    ['Dent-Decal', TEX.dentDecal(9)],
    ['Rost', TEX.rustMaterial().map],
    ['Beton', TEX.concreteMaterial(false).map],
    ['Fassade', TEX.facadeMaterial(3).map],
    ['Gras', TEX.grassMaterial().map],
    ['Smoke', TEX.smokeSprite()],
    ['Fire', TEX.fireSprite()]
  ];
  gridDefs.forEach(function (def, i) {
    var col = i % 4, row = (i / 4) | 0;
    var plane;
    if (def[1]) {
      plane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4),
        new THREE.MeshBasicMaterial({ map: def[1], transparent: true, side: THREE.DoubleSide }));
    } else {
      // Material-Sample: Kugel mit dem jeweiligen Material
      var sampleMat = def[0] === 'Lack-Flake' ? TEX.paintMaterial(0x8010a0, { flake: true })
        : TEX.glassMaterial(0x0a0f14);
      plane = new THREE.Mesh(new THREE.SphereGeometry(1.2, 24, 16), sampleMat);
    }
    plane.position.set(-9 + col * 6, 6.5 - row * 3.4, -16);
    texGrid.add(plane);
  });

  /* ===== Rauch-/Feuer-Partikel-Studie über Stage-3-Auto ===== */
  var smokeGeo = new THREE.BufferGeometry();
  var N = 60;
  var smPos = new Float32Array(N * 3);
  var smData = [];
  for (var p = 0; p < N; p++) {
    smData.push({ t: Math.random(), sp: 0.4 + Math.random() * 0.8, ox: (Math.random() - 0.5) * 0.6, oz: (Math.random() - 0.5) * 0.6 });
  }
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smPos, 3));
  var smokeMat = new THREE.PointsMaterial({
    map: TEX.smokeSprite(), size: 2.2, transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.NormalBlending
  });
  var smokePts = new THREE.Points(smokeGeo, smokeMat);
  smokePts.position.set(10.5, 0.8, 0);
  scene.add(smokePts);
  var fireMat = new THREE.PointsMaterial({
    map: TEX.fireSprite(), size: 0.9, transparent: true, opacity: 0.85,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  var fireGeo = smokeGeo.clone();
  var firePts = new THREE.Points(fireGeo, fireMat);
  firePts.position.copy(smokePts.position);
  scene.add(firePts);

  /* ===== Interaktion ===== */
  var demoStage = 0;
  var btnStage = document.getElementById('b-stage');
  var btnCycle = document.getElementById('b-cycle');
  var btnNight = document.getElementById('b-night');
  var btnTex = document.getElementById('b-tex');
  var btnBoom = document.getElementById('b-boom');
  var info = document.getElementById('info');
  var stageNames = ['heil', ' stumpfer Lack (Performance-Verlust)', 'Dellen + Teile ab', 'WRACK (Rost/Fehler)'];

  /* 💥 Knall: Trümmer + Flash + Brandspur am Stage-3-Auto (FX-Studie) */
  btnBoom.addEventListener('click', function () {
    var wreck = cars[3];
    var p = wreck.position.clone();
    p.y = 0.6;
    FX.debrisBurst(window.__lab.scene, p, { count: 28, color: 0x8a8f98, size: 0.13, speed: 7 });
    FX.debrisBurst(window.__lab.scene, p, { count: 10, color: 0xb01818, size: 0.18, speed: 5 });
    FX.flash(window.__lab.scene, p, 3.2);
    FX.scorchMark(window.__lab.scene, p, 1.8);
  });

  function setStage(s) {
    demoStage = s;
    btnStage.textContent = 'Schadens-Stufen: ' + s;
    info.textContent = 'Stage ' + s + ' = ' + stageNames[s] + '.';
    cars.forEach(function (c, i) { c.visible = true; });
  }
  btnStage.addEventListener('click', function () { setStage((demoStage + 1) % 4); });
  var cycling = false;
  btnCycle.addEventListener('click', function () {
    cycling = !cycling;
    btnCycle.classList.toggle('on', cycling);
  });
  btnNight.addEventListener('click', function () {
    night = !night;
    btnNight.classList.toggle('on', night);
    scene.remove(skyMesh);
    skyMesh = new THREE.Mesh(new THREE.SphereGeometry(200, 24, 16), TEX.skyMaterial(night));
    scene.add(skyMesh);
    scene.environment = buildEnv(); // Reflexionen an Tag/Nacht anpassen
    facades.forEach(function (b, i) { b.material = TEX.facadeMaterial(i, night); });
    hemi.intensity = night ? 0.25 : 0.75;
    sun.intensity = night ? 0.15 : 1.5;
    scene.fog.color.set(night ? 0x05070f : 0x0c1226);
    renderer.setClearColor(night ? 0x05070f : 0x87a8c8);
  });
  btnTex.addEventListener('click', function () {
    texGrid.visible = !texGrid.visible;
    btnTex.classList.toggle('on', texGrid.visible);
  });

  /* Kamera-Orbit (einfach, für Studie) */
  var camAngle = 0.5, camDist = 22, camH = 7;
  var dragging = false, lx = 0, ly = 0;
  var cv = renderer.domElement;
  cv.addEventListener('pointerdown', function (e) { dragging = true; lx = e.clientX; ly = e.clientY; });
  window.addEventListener('pointerup', function () { dragging = false; });
  window.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    camAngle -= (e.clientX - lx) * 0.005;
    camH = Math.max(1.5, Math.min(30, camH + (e.clientY - ly) * 0.03));
    lx = e.clientX; ly = e.clientY;
  });
  cv.addEventListener('wheel', function (e) { camDist = Math.max(6, Math.min(80, camDist + e.deltaY * 0.02)); }, { passive: true });

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  var clock = new THREE.Clock();
  var tAcc = 0;
  function tick() {
    var dt = Math.min(clock.getDelta(), 0.1);
    tAcc += dt;
    FX.update(dt);
    /* Rauch aufsteigen lassen */
    var pos = smokeGeo.attributes.position.array;
    for (var i = 0; i < N; i++) {
      var d = smData[i];
      d.t += dt * d.sp * 0.5;
      if (d.t > 1) d.t -= 1;
      pos[i * 3] = d.ox * (1 + d.t * 2.5);
      pos[i * 3 + 1] = d.t * 5.5;
      pos[i * 3 + 2] = d.oz * (1 + d.t * 2.5);
    }
    smokeGeo.attributes.position.needsUpdate = true;
    // Feuer bleibt tief am Wrack, Rauch steigt darüber
    var fpos = fireGeo.attributes.position.array;
    for (var fi = 0; fi < N; fi++) {
      fpos[fi * 3] = pos[fi * 3] * 0.7;
      fpos[fi * 3 + 1] = pos[fi * 3 + 1] * 0.35;
      fpos[fi * 3 + 2] = pos[fi * 3 + 2] * 0.7;
    }
    fireGeo.attributes.position.needsUpdate = true;
    /* Zyklus */
    if (cycling) {
      if (Math.floor(tAcc * 1.2) % 4 !== demoStage) setStage(Math.floor(tAcc * 1.2) % 4);
    }
    /* Kamera */
    camera.position.set(Math.sin(camAngle) * camDist, camH, Math.cos(camAngle) * camDist);
    camera.lookAt(0, 1.2, 0);
    renderer.render(scene, camera);
  }
  /* Headless-tauglich: manuell antreibbar */
  window.__lab = { tick: tick, scene: scene, cars: cars, camera: camera, renderer: renderer, setStage: setStage, TEX: TEX, CAR: CAR, FX: FX };
  (function loop() { requestAnimationFrame(loop); tick(); })();
})();