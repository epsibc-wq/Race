/* ============================================================
   CRASH CITY — game.js
   Komplettes Spiel: prozedurale Stadt, Arcade-Physik,
   Damage-Loop (DAMAGE), Partikel (Rauch/Feuer/Sparks/Trümmer),
   Multiplayer (MP host-authoritativ), HUD + Minimap, WebAudio.
   API: window.GAME { start, stop, debug }
   made by epsimc
   ============================================================ */
(function (G) {
  'use strict';
  var THREE = G.THREE, TEX = G.TEX, CAR = G.CAR, DAMAGE = G.DAMAGE, MP = G.MP;

  /* ================= Welt-Konstanten ================= */
  var PITCH = 52, ROAD_W = 12, WORLD = 120;   // Straßengitter + Weltgrenze
  var STREETS = [-104, -52, 0, 52, 104];
  var BLOCK_C = [-78, -26, 26, 78];           // Block-Mitten
  var PALETTE = [0xb01818, 0x1868c0, 0x18a048, 0xe0a010, 0x7a18b0, 0xd8dde6, 0x141821, 0xd04818, 0x30b0c8, 0x902050];
  var CAR_CFG = { L: 4.4, W: 1.9, H: 0.62, wheelR: 0.34 };
  var SPAWNS = [
    { x: 3, z: -10, r: 0 }, { x: -3, z: 10, r: Math.PI },
    { x: 10, z: 3, r: -Math.PI / 2 }, { x: -10, z: -3, r: Math.PI / 2 }
  ];

  function hashStr(s) {
    var h = 2166136261 >>> 0;
    s = String(s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function colorFor(name) { return PALETTE[hashStr(name) % PALETTE.length]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function angLerp(a, b, t) {
    var d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  /* ================= Renderer / Szene ================= */
  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500);
  var night = false;
  scene.fog = new THREE.Fog(0x87a8c8, 60, 220);

  var skyMesh = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 16), TEX.skyMaterial(false));
  scene.add(skyMesh);

  function buildEnv() {
    var envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), TEX.skyMaterial(night)));
    var gnd = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
      new THREE.MeshBasicMaterial({ color: night ? 0x0a0c12 : 0x3a3d42 }));
    gnd.rotation.x = -Math.PI / 2; gnd.position.y = -2;
    envScene.add(gnd);
    var pmrem = new THREE.PMREMGenerator(renderer);
    var rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    return rt.texture;
  }
  scene.environment = buildEnv();

  var hemi = new THREE.HemisphereLight(0x9db4ff, 0x2a2620, 0.75);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xfff2dc, 1.5);
  sun.position.set(18, 30, 12);
  scene.add(sun);
  var streetLights = [];

  function updateFacades() {
    facades.forEach(function (f) { f.mesh.material = TEX.facadeMaterial(f.seed, night); });
  }
  function setNight(n) {
    night = n;
    scene.remove(skyMesh);
    skyMesh = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 16), TEX.skyMaterial(night));
    scene.add(skyMesh);
    scene.environment = buildEnv();
    hemi.intensity = night ? 0.28 : 0.75;
    sun.intensity = night ? 0.12 : 1.5;
    sun.color.set(night ? 0x9db8ff : 0xfff2dc);
    scene.fog.color.set(night ? 0x05070f : 0x87a8c8);
    streetLights.forEach(function (l) { l.intensity = night ? 14 : 0; l.map && (l.map = null); });
    updateFacades();
  }

  /* ================= Partikel ================= */
  function PSystem(max, sprite, size, blending, opacity, grav) {
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(max * 3);
    for (var i = 0; i < max; i++) { pos[i * 3 + 1] = -9999; }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var mat = new THREE.PointsMaterial({
      map: sprite, size: size, transparent: true, opacity: opacity,
      depthWrite: false, blending: blending, sizeAttenuation: true
    });
    var pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
    var data = [], cursor = 0;
    function spawn(x, y, z, vx, vy, vz, life) {
      var i = cursor; cursor = (cursor + 1) % max;
      data[i] = { x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, t: 0, life: life, grav: grav || 0 };
      pos[i * 3] = x; pos[i * 3 + 1] = -9999; pos[i * 3 + 2] = z;
    }
    function update(dt) {
      for (var i = 0; i < max; i++) {
        var d = data[i];
        if (!d || d.t >= d.life) continue;
        d.t += dt;
        if (d.t >= d.life) { pos[i * 3 + 1] = -9999; continue; }
        d.vy -= (d.grav || 0) * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        pos[i * 3] = d.x; pos[i * 3 + 1] = d.y; pos[i * 3 + 2] = d.z;
      }
      geo.attributes.position.needsUpdate = true;
    }
    return { spawn: spawn, update: update, points: pts };
  }
  var smokeSys = PSystem(400, TEX.smokeSprite(), 2.4, THREE.NormalBlending, 0.5, 0.4);
  var fireSys = PSystem(300, TEX.fireSprite(), 1.1, THREE.AdditiveBlending, 0.9, 0);
  var sparkSys = PSystem(400, TEX.sparkSprite(), 0.45, THREE.AdditiveBlending, 1.0, 12);
  function spawnSmoke(x, y, z, vx, vy, vz, life) {
    smokeSys.spawn(x, y, z, vx, vy, vz, life || (1.5 + Math.random() * 1.5));
  }
  function spawnFire(x, y, z) {
    fireSys.spawn(x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8,
      (Math.random() - 0.5) * 0.8, 1.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8, 0.35 + Math.random() * 0.4);
  }
  function spawnSparks(x, y, z, n, speed) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, b = (Math.random() - 0.3) * 1.4;
      var s = (0.4 + Math.random() * 0.6) * (speed || 6);
      sparkSys.spawn(x, y, z, Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s + 2, Math.sin(a) * Math.cos(b) * s, 0.25 + Math.random() * 0.45);
    }
  }

  /* ================= Trümmer (debris) ================= */
  var debris = []; // {mesh, vx,vy,vz, life}
  function spawnDebris(x, y, z, color) {
    var g = new THREE.Group();
    for (var i = 0; i < 3; i++) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(0.25 + Math.random() * 0.4, 0.1 + Math.random() * 0.15, 0.3 + Math.random() * 0.4),
        new THREE.MeshStandardMaterial({ color: color || 0x2a2b30, metalness: 0.6, roughness: 0.6 }));
      m.position.set((Math.random() - 0.5) * 0.5, Math.random() * 0.3, (Math.random() - 0.5) * 0.5);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      g.add(m);
    }
    scene.add(g);
    debris.push({
      mesh: g,
      vx: (Math.random() - 0.5) * 8, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 8,
      rx: (Math.random() - 0.5) * 8, rz: (Math.random() - 0.5) * 8,
      life: 9
    });
  }
  function updateDebris(dt) {
    for (var i = debris.length - 1; i >= 0; i--) {
      var d = debris[i];
      d.life -= dt;
      if (d.life <= 0) { scene.remove(d.mesh); debris.splice(i, 1); continue; }
      d.vy -= 12 * dt;
      d.mesh.position.x += d.vx * dt; d.mesh.position.z += d.vz * dt;
      d.mesh.position.y = Math.max(0.1, d.mesh.position.y + d.vy * dt);
      if (d.mesh.position.y <= 0.1) { d.vy *= -0.3; d.vx *= 0.8; d.vz *= 0.8; }
      d.mesh.rotation.x += d.rx * dt; d.mesh.rotation.z += d.rz * dt;
    }
  }

  /* ================= Explosion ================= */
  function explode(x, y, z) {
    var v = new THREE.Vector3(x, y + 0.6, z);
    spawnSparks(x, y + 0.6, z, 90, 10);
    for (var i = 0; i < 40; i++) spawnSmoke(x + (Math.random() - 0.5) * 3, y + 0.5, z + (Math.random() - 0.5) * 3,
      (Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6, 2 + Math.random() * 2);
    if (G.FX) {
      G.FX.flash(scene, v, 4);
      G.FX.scorchMark(scene, v, 2.4);
      G.FX.debrisBurst(scene, v, { count: 34, size: 0.16, speed: 9, color: 0x8a8f98 });
    }
    shake = Math.max(shake, 1.6);
    audio.explode();
  }
  var shake = 0;

  /* ================= Audio (WebAudio, synth) ================= */
  var audio = (function () {
    var ctx = null, osc = null, osc2 = null, gain = null, filt = null;
    function init() {
      if (ctx) return;
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        gain = ctx.createGain(); gain.gain.value = 0;
        filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 500;
        osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 55;
        osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 28;
        var g2 = ctx.createGain(); g2.gain.value = 0.5;
        osc.connect(filt); osc2.connect(g2); g2.connect(filt);
        filt.connect(gain); gain.connect(ctx.destination);
        osc.start(); osc2.start();
      } catch (e) { ctx = null; }
    }
    function engine(speed, throttle) {
      if (!ctx) return;
      var f = 42 + speed * 3.2 + throttle * 40;
      osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.08);
      osc2.frequency.setTargetAtTime(f * 0.5, ctx.currentTime, 0.08);
      gain.gain.setTargetAtTime(0.03 + throttle * 0.09 + speed * 0.0012, ctx.currentTime, 0.1);
    }
    function explodeSfx() {
      if (!ctx) return;
      try {
        var len = ctx.sampleRate * 0.9, buf = ctx.createBuffer(1, len, ctx.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
        var src = ctx.createBufferSource(); src.buffer = buf;
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
        var g = ctx.createGain(); g.gain.value = 0.55;
        src.connect(f); f.connect(g); g.connect(ctx.destination);
        src.start();
      } catch (e) {}
    }
    return { init: init, engine: engine, explode: explodeSfx, off: function () { if (gain) gain.gain.value = 0; } };
  })();
  function onFirstGesture() { audio.init(); }
  window.addEventListener('keydown', onFirstGesture, { once: true });
  window.addEventListener('pointerdown', onFirstGesture, { once: true });

  /* ================= Stadt bauen (deterministisch, Seed 1337) ================= */
  var colliders = [];      // {minX,maxX,minZ,maxZ, h}
  var cones = [];          // {x,z,r,vx,vz,vy, flying, mesh}
  var parked = [];         // {x,z, mesh, ds, color}

  var cityGroup = new THREE.Group();
  scene.add(cityGroup);
  var facades = []; // {mesh, seed} — Tag/Nacht-Material-Swap

  (function buildCity() {
    var rnd = TEX.rng(1337);
    /* Boden */
    var as = TEX.asphaltMaps(512, 4242, night);
    [as.map, as.roughnessMap, as.bumpMap].forEach(function (t) { t.repeat.set(40, 40); });
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300),
      new THREE.MeshStandardMaterial({
        map: as.map, roughnessMap: as.roughnessMap, bumpMap: as.bumpMap,
        bumpScale: 0.3, metalness: 0.05, roughness: 1.0
      }));
    ground.rotation.x = -Math.PI / 2;
    cityGroup.add(ground);

    /* Straßenmarkierungen: Mittellinien entlang jeder Straße */
    var mid = TEX.roadStripes('mid', false);
    for (var s = 0; s < STREETS.length; s++) {
      var m1 = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 240),
        new THREE.MeshBasicMaterial({ map: mid, transparent: true, depthWrite: false, opacity: 0.95 }));
      m1.rotation.x = -Math.PI / 2; m1.rotation.z = 0;
      m1.position.set(STREETS[s], 0.02, 0);
      cityGroup.add(m1);
      var m2 = new THREE.Mesh(new THREE.PlaneGeometry(240, 0.9),
        new THREE.MeshBasicMaterial({ map: mid, transparent: true, depthWrite: false, opacity: 0.95 }));
      m2.rotation.x = -Math.PI / 2; m2.rotation.z = Math.PI / 2;
      m2.position.set(0, 0.02, STREETS[s]);
      cityGroup.add(m2);
    }

    /* Blöcke: Gehweg-Platte + Gebäude + Gras */
    var concrete = TEX.concreteMaterial(night);
    var grass = TEX.grassMaterial();
    for (var bx = 0; bx < BLOCK_C.length; bx++) {
      for (var bz = 0; bz < BLOCK_C.length; bz++) {
        var cx = BLOCK_C[bx], cz = BLOCK_C[bz];
        var slab = new THREE.Mesh(new THREE.BoxGeometry(41, 0.24, 41), concrete);
        slab.position.set(cx, 0.12, cz);
        cityGroup.add(slab);
        colliders.push({ minX: cx - 20.5, maxX: cx + 20.5, minZ: cz - 20.5, maxZ: cz + 20.5 });
        /* 1–3 Gebäude pro Block */
        var n = 1 + (rnd() * 3 | 0);
        for (var b = 0; b < n; b++) {
          var bw = 9 + rnd() * 9, bd = 9 + rnd() * 9, bh = 8 + rnd() * 26;
          var ox = (rnd() - 0.5) * (36 - bw), oz = (rnd() - 0.5) * (36 - bd);
          var seed = 10 + bx * 5 + bz * 3 + b;
          var bl = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), TEX.facadeMaterial(seed, night));
          bl.position.set(cx + ox, 0.24 + bh / 2, cz + oz);
          cityGroup.add(bl);
          facades.push({ mesh: bl, seed: seed });
        }
        /* Parks (Gras) in manchen Blöcken */
        if (rnd() < 0.55) {
          var park = new THREE.Mesh(new THREE.BoxGeometry(30, 0.06, 30), grass);
          park.position.set(cx, 0.27, cz);
          cityGroup.add(park);
        }
      }
    }

    /* Ampel-/Blechbarrieren (crashable) */
    var barrierMat = new THREE.MeshStandardMaterial({ color: 0xc8402c, metalness: 0.4, roughness: 0.5 });
    var barrierDefs = [
      { x: 6, z: -14, w: 3.2, d: 0.7 }, { x: -6, z: 14, w: 3.2, d: 0.7 },
      { x: 14, z: 6, w: 0.7, d: 3.2 }, { x: -14, z: -6, w: 0.7, d: 3.2 }
    ];
    barrierDefs.forEach(function (bd) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(bd.w, 0.9, bd.d), barrierMat);
      m.position.set(bd.x, 0.45, bd.z);
      cityGroup.add(m);
      colliders.push({
        minX: bd.x - bd.w / 2, maxX: bd.x + bd.w / 2,
        minZ: bd.z - bd.d / 2, maxZ: bd.z + bd.d / 2
      });
    });

    /* Hütchen-Cluster */
    var coneMat = new THREE.MeshStandardMaterial({ map: TEX.coneStripe(), metalness: 0.1, roughness: 0.7 });
    function addCone(x, z) {
      var g = new THREE.Group();
      var c = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 14), coneMat);
      c.position.y = 0.35; g.add(c);
      var base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xc2501a, metalness: 0.1, roughness: 0.8 }));
      base.position.y = 0.03; g.add(base);
      g.position.set(x, 0.24, z);
      cityGroup.add(g);
      cones.push({ x: x, z: z, r: 0.3, vx: 0, vz: 0, vy: 0, flying: false, mesh: g, spin: 0 });
    }
    for (var i = 0; i < 6; i++) addCone(4 + i * 1.3, -4.5);
    for (var j = 0; j < 5; j++) addCone(-4.5, 4 + j * 1.3);
    for (var k = 0; k < 4; k++) addCone(50 + k * 1.3, -4);

    /* Geparkte (zerstörbare) Autos */
    var parkDefs = [
      { x: 52, z: -8, r: Math.PI / 2, c: 0x2266cc },
      { x: -52, z: 8, r: -Math.PI / 2, c: 0x8899aa },
      { x: 8, z: 52, r: 0, c: 0x44aa55 }
    ];
    parkDefs.forEach(function (pd) {
      var car = CAR.buildCar({ paint: pd.c, L: CAR_CFG.L, W: CAR_CFG.W, H: CAR_CFG.H, wheelR: CAR_CFG.wheelR });
      car.position.set(pd.x, 0, pd.z);
      car.rotation.y = pd.r;
      cityGroup.add(car);
      var ds = DAMAGE.attach(car, hashStr('park' + pd.x) % 97 + 1);
      parked.push({ x: pd.x, z: pd.z, mesh: car, ds: ds, color: pd.c });
    });

    /* Straßenlaternen an Kreuzungen (zentrale 4 mit Licht) */
    var poleMat = new THREE.MeshStandardMaterial({ color: 0x30323a, metalness: 0.8, roughness: 0.4 });
    var lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0xffdf90, emissiveIntensity: 2.0 });
    var lampDefs = [
      { x: -6.5, z: -6.5 }, { x: 6.5, z: 6.5 }, { x: -58.5, z: -58.5 }, { x: 58.5, z: 58.5 }
    ];
    lampDefs.forEach(function (ld, idx) {
      var g = new THREE.Group();
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 8), poleMat);
      pole.position.y = 3.5; g.add(pole);
      var head = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), lampMat);
      head.position.y = 7; g.add(head);
      g.position.set(ld.x, 0, ld.z);
      cityGroup.add(g);
      if (idx < 4) {
        var pl = new THREE.PointLight(0xffd9a0, 0, 40, 1.6);
        pl.position.set(ld.x, 6.4, ld.z);
        scene.add(pl);
        streetLights.push(pl);
      }
    });
  })();

  /* ================= Fahrzeug-Physik (gemeinsam Host/Client) ================= */
  function newDriveState(spawn) {
    return { x: spawn.x, z: spawn.z, rot: spawn.r, vx: 0, vz: 0 };
  }
  /* step(d, input, mods, dt) — deterministisch; Collisions + Damage-Rückgabe */
  function stepCar(d, input, mods, dt, out) {
    out = out || { impacts: [] };
    var fwdX = Math.sin(d.rot), fwdZ = Math.cos(d.rot);
    var rightX = Math.cos(d.rot), rightZ = -Math.sin(d.rot);
    /* Antriebsrichtung (vorwärts / rückwärts) */
    var fSpd = d.vx * fwdX + d.vz * fwdZ;
    var accel = 0;
    if (input.throttle > 0.02) accel = 14.5 * input.throttle * (mods ? mods.powerMul : 1);
    if (input.brake > 0.02) {
      if (fSpd > 0.6) accel = -22 * input.brake;
      else accel = -9.5 * input.brake; // rückwärts
    }
    d.vx += fwdX * accel * dt; d.vz += fwdZ * accel * dt;
    /* Luft-/Rollwiderstand */
    var spd = Math.hypot(d.vx, d.vz);
    if (spd > 0.001) {
      var damp = (0.5 + spd * 0.006) * dt;
      d.vx -= d.vx * damp; d.vz -= d.vz * damp;
    }
    /* Grip: Lateral dämpfen */
    var grip = (input.handbrake ? 2.2 : 6.5) * (mods ? mods.gripMul : 1);
    var rSpd = d.vx * rightX + d.vz * rightZ;
    rSpd *= Math.max(0, 1 - grip * dt);
    var fSpd2 = d.vx * fwdX + d.vz * fwdZ;
    d.vx = fwdX * fSpd2 + rightX * rSpd;
    d.vz = fwdZ * fSpd2 + rightZ * rSpd;
    /* Lenkung */
    var steerEff = input.steer * 1.55 * clamp(Math.abs(fSpd2) / 5.5, 0.12, 1) * (fSpd2 >= 0 ? 1 : -1);
    if (input.handbrake) steerEff *= 1.3;
    d.rot += steerEff * dt;
    /* Position */
    d.x += d.vx * dt; d.z += d.vz * dt;
    /* Weltgrenze */
    d.x = clamp(d.x, -WORLD, WORLD); d.z = clamp(d.z, -WORLD, WORLD);

    /* Kollisionen: 2 Kontaktkreise (vorne/hinten) vs AABBs */
    var carR = 1.25;
    [[fwdX, fwdZ, 1.15, 'front'], [-fwdX, -fwdZ, 1.15, 'rear']].forEach(function (c) {
      var px = d.x + c[0] * c[2], pz = d.z + c[1] * c[2];
      for (var i = 0; i < colliders.length; i++) {
        var C = colliders[i];
        var nx = clamp(px, C.minX, C.maxX), nz = clamp(pz, C.minZ, C.maxZ);
        var dx = px - nx, dz = pz - nz;
        var dist2 = dx * dx + dz * dz;
        if (dist2 >= carR * carR) continue;
        var dist = Math.sqrt(dist2) || 0.0001;
        var ux = dx / dist, uz = dz / dist;
        var pen = carR - dist;
        d.x += ux * pen; d.z += uz * pen;
        var vDot = d.vx * ux + d.vz * uz;
        if (vDot < 0) {
          var e = 0.32;
          d.vx -= (1 + e) * vDot * ux;
          d.vz -= (1 + e) * vDot * uz;
          var impact = -vDot;
          if (impact > 1.2) out.impacts.push({ x: px, z: pz, nX: ux, nZ: uz, impact: impact, side: c[3] });
        }
      }
    });
    /* Hütchen */
    var cx0 = d.x, cz0 = d.z;
    for (var ci = 0; ci < cones.length; ci++) {
      var cone = cones[ci];
      var cdx = cone.x - cx0, cdz = cone.z - cz0;
      var cd2 = cdx * cdx + cdz * cdz;
      if (cd2 < 1.7 * 1.7 && !cone.flying) {
        var cd = Math.sqrt(cd2) || 0.0001;
        var cux = cdx / cd, cuz = cdz / cd;
        var cspeed = Math.hypot(d.vx, d.vz);
        cone.flying = true;
        cone.vx = cux * (3 + cspeed * 1.1);
        cone.vz = cuz * (3 + cspeed * 1.1);
        cone.vy = 1.5 + cspeed * 0.25;
        cone.spin = (Math.random() - 0.5) * 12;
        d.vx *= 0.97; d.vz *= 0.97;
        if (cspeed > 3) out.impacts.push({ x: cx0, z: cz0, nX: -cux, nZ: -cuz, impact: cspeed * 0.5, side: 'cone' });
      }
    }
    /* Geparkte Autos (Kreis-Kollision) */
    for (var pi = 0; pi < parked.length; pi++) {
      var pk = parked[pi];
      var pdx = pk.x - d.x, pdz = pk.z - d.z;
      var pd2 = pdx * pdx + pdz * pdz;
      if (pd2 < 3.1 * 3.1) {
        var pd = Math.sqrt(pd2) || 0.0001;
        var pux = pdx / pd, pud = pdz / pd;
        var pen2 = 3.1 - pd;
        d.x -= pux * pen2 * 0.5; d.z -= pud * pen2 * 0.5;
        var pvDot = d.vx * pux + d.vz * pud;
        if (pvDot < 0) {
          d.vx -= 1.3 * pvDot * pux; d.vz -= 1.3 * pvDot * pud;
          var pimpact = -pvDot;
          if (pimpact > 1.5) out.impacts.push({ x: d.x, z: d.z, nX: -pux, nZ: -pud, impact: pimpact, side: 'parked' });
          pk._lastHit = { nx: -pux, nz: -pud, impact: pimpact };
        }
      }
    }
    return d;
  }

  function pickPart(imp, rot) {
    var fwdX = Math.sin(rot), fwdZ = Math.cos(rot);
    var rightX = Math.cos(rot), rightZ = -Math.sin(rot);
    var dotF = imp.nX * fwdX + imp.nZ * fwdZ;
    if (dotF > 0.45) return 'bumperF';
    if (dotF < -0.45) return 'bumperR';
    var dotR = imp.nX * rightX + imp.nZ * rightZ;
    return dotR > 0 ? 'doorR' : 'doorL';
  }
  function applyImpacts(ds, d, impacts) {
    impacts.forEach(function (imp) {
      var part = imp.side === 'cone' ? 'body' : pickPart(imp, d.rot);
      var hp = Math.max(0, (imp.impact - 2.0) * 1.6);
      if (hp <= 0.3) return;
      var r = ds.hit(part, hp);
      /* Sekundärschaden: Body + Rad auf der Stoßseite */
      if (part === 'doorL' || part === 'doorR') {
        var front = Math.sin(d.rot) * imp.nX + Math.cos(d.rot) * imp.nZ > 0;
        var wheel = (part === 'doorL' ? 'wheelL' : 'wheelR') + (front ? 'F' : 'R');
        ds.hit(wheel, hp * 0.35);
      }
      if (hp > 6) ds.hit('body', hp * 0.25);
      return r;
    });
  }

  /* ================= Autos verwalten (eigene + Remote) ================= */
  var players = {};    // name -> { car3d, shadow, ds, d, color, isMe }
  var myName = 'Racer';
  var mpHost = null, mpClient = null;
  var hostPlayers = {}; // host-seitig: peerId -> { name, ... } gemirrtelt über mpnet.players
  var hostJoinIdx = 0;

  function spawnShadow(car3d) {
    var map = (typeof TEX.contactShadowTex === 'function') ? TEX.contactShadowTex() : null;
    var sh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.2),
      new THREE.MeshBasicMaterial({
        map: map, color: 0x000000, transparent: true,
        opacity: map ? 0.85 : 0.4, depthWrite: false
      }));
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.02;
    scene.add(sh);
    return sh;
  }
  function makeCar3d(name) {
    var car = CAR.buildCar({
      paint: colorFor(name), L: CAR_CFG.L, W: CAR_CFG.W, H: CAR_CFG.H,
      wheelR: CAR_CFG.wheelR, spoke: 0x14151a
    });
    scene.add(car);
    return car;
  }
  function placePlayer(name, spawnIdx, x, z, rot) {
    var sp = SPAWNS[(spawnIdx || hashStr(name) % 4) % 4];
    var car3d = makeCar3d(name);
    var d = newDriveState({ x: x !== undefined ? x : sp.x, z: z !== undefined ? z : sp.z, r: rot !== undefined ? rot : sp.r });
    var ds = DAMAGE.attach(car3d, (hashStr(name) % 89) + 2);
    var p = { name: name, car3d: car3d, shadow: spawnShadow(car3d), ds: ds, d: d, color: colorFor(name) };
    players[name] = p;
    return p;
  }
  function removePlayer(name) {
    var p = players[name];
    if (!p) return;
    scene.remove(p.car3d);
    if (p.shadow) scene.remove(p.shadow);
    delete players[name];
  }
  function respawnPlayer(name) {
    var p = players[name];
    if (!p) return;
    scene.remove(p.car3d);
    if (p.shadow) scene.remove(p.shadow);
    var sp = SPAWNS[hashStr(name) % 4];
    p.car3d = makeCar3d(name);
    p.shadow = spawnShadow(p.car3d);
    p.ds = DAMAGE.attach(p.car3d, (hashStr(name) % 89) + 2);
    p.d = newDriveState({ x: sp.x, z: sp.z, r: sp.r });
    toast(name + ' ist zurück!');
  }

  function carSync(p) {
    p.car3d.position.set(p.d.x, 0, p.d.z);
    p.car3d.rotation.y = p.d.rot;
    p.shadow.position.set(p.d.x, 0.02, p.d.z);
    p.shadow.rotation.z = -p.d.rot;
  }

  /* Effekte pro Fahrzeug-Frame (Rauch/Feuer/Trümmer) — nur für sichtbar gerenderte Autos */
  function fxFor(p, dt) {
    var st = p.ds.state;
    var x = p.d.x, z = p.d.z;
    if (st.exploded) return;
    var stage = st.stage;
    if (stage >= 1 && stage < 3) {
      if (Math.random() < dt * 6) {
        spawnSmoke(x + (Math.random() - 0.5) * 1.4, 0.7, z + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 0.5, 0.8 + Math.random(), (Math.random() - 0.5) * 0.5, 1.8);
      }
    }
    if (stage >= 3) {
      var n = Math.random() < dt * 30 ? 3 : 1;
      for (var i = 0; i < n; i++) spawnFire(x, 0.55, z);
      if (Math.random() < dt * 10) {
        spawnSmoke(x + (Math.random() - 0.5) * 1.6, 1.0, z + (Math.random() - 0.5) * 1.6,
          (Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6, 2.2);
      }
    }
    /* Auspuff-Puff bei Vollgas */
    var myInput = p._input || { throttle: 0 };
    if (myInput.throttle > 0.85 && stage < 3 && Math.random() < dt * 12) {
      var bx = x - Math.sin(p.d.rot) * 2.1, bz = z - Math.cos(p.d.rot) * 2.1;
      spawnSmoke(bx, 0.35, bz, -Math.sin(p.d.rot) * 1.5, 0.3, -Math.cos(p.d.rot) * 1.5, 0.9);
    }
  }

  function damageEvents(p, dt) {
    p.ds.tick(dt, function (state, ev) {
      if (ev === 'explode') {
        state.exploded = true;
        explode(p.d.x, 0.6, p.d.z);
        toast('💥 ' + p.name + ' explodiert!');
      } else if (ev.indexOf('part-off:') === 0) {
        var partName = ev.slice(9);
        if (G.FX) G.FX.debrisBurst(scene, new THREE.Vector3(p.d.x, 0.8, p.d.z), { count: 12, size: 0.2, speed: 5, color: p.color });
        toast(partName === 'hood' ? '🔧 Haube ab!' : partName === 'glass' ? '🪟 Glas weg!' : '🚪 Tür ab!');
      }
    });
  }

  /* ================= HUD ================= */
  var el = function (id) { return document.getElementById(id); };
  var speedEl = el('speed'), hpbar = el('hpbar'), stageNote = el('stagenote'),
    playersEl = el('players'), toastEl = el('toast'), minimapC = el('minimap');
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.style.opacity = 1;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.style.opacity = 0; }, 2600);
  }
  var STAGE_NAMES = ['HEIL', 'LACK STUMPF — Motor leidet', 'DELLE + TEILE AB', '🔥 WRACK — brennt!'];
  var _lastStageShown = -1;

  /* Minimap-Grundbild (einmalig) */
  var mapBase = document.createElement('canvas');
  mapBase.width = 150; mapBase.height = 150;
  (function () {
    var c = mapBase.getContext('2d');
    var sc = 150 / 250; // Welt 250 -> 150px
    c.fillStyle = '#0a0d18'; c.fillRect(0, 0, 150, 150);
    c.fillStyle = '#232b42';
    for (var bx = 0; bx < BLOCK_C.length; bx++)
      for (var bz = 0; bz < BLOCK_C.length; bz++)
        c.fillRect((BLOCK_C[bx] + 125) * sc - 20 * sc, (BLOCK_C[bz] + 125) * sc - 20 * sc, 40 * sc, 40 * sc);
    c.fillStyle = '#39415c';
    STREETS.forEach(function (s) {
      c.fillRect((s + 125) * sc - 6 * sc, 0, 12 * sc, 150);
      c.fillRect(0, (s + 125) * sc - 6 * sc, 150, 12 * sc);
    });
  })();
  function drawMap() {
    var c = minimapC.getContext('2d');
    c.clearRect(0, 0, 150, 150);
    c.drawImage(mapBase, 0, 0);
    var sc = 150 / 250;
    for (var name in players) {
      var p = players[name];
      c.fillStyle = (name === myName) ? '#7ce08a' : '#ffd76a';
      c.beginPath();
      c.arc((p.d.x + 125) * sc, (p.d.z + 125) * sc, name === myName ? 4 : 3, 0, Math.PI * 2);
      c.fill();
    }
    cones.forEach(function (cn) {
      c.fillStyle = 'rgba(232,88,24,.7)';
      c.fillRect((cn.x + 125) * sc - 1, (cn.z + 125) * sc - 1, 2, 2);
    });
  }
  function updateHUD(p) {
    var v = Math.hypot(p.d.vx, p.d.vz);
    speedEl.innerHTML = Math.round(v * 3.6) + '<span class="u">km/h</span>';
    var hpTotal = 0;
    for (var k in DAMAGE.PART_HP) hpTotal += Math.max(0, p.ds.state.hp[k] || 0);
    var pct = Math.round(hpTotal / 100 * 100);
    hpbar.style.width = pct + '%';
    hpbar.style.background = pct > 60 ? 'var(--accent)' : pct > 30 ? 'var(--warn)' : 'var(--danger)';
    var st = p.ds.state;
    stageNote.textContent = st.exploded ? '💥 ZERSTÖRT — R = Neustart' : 'Stage ' + st.stage + ' · ' + STAGE_NAMES[st.stage];
    /* Stage-Chips (Design-System): gefüllt = Akzent, bei Explosion = Danger */
    var fill = st.exploded ? 3 : st.stage;
    for (var ci = 0; ci <= 3; ci++) {
      var chip = document.getElementById('st' + ci);
      if (!chip) continue;
      chip.style.background = (ci <= fill) ? (st.exploded ? 'var(--danger)' : 'var(--accent)') : 'var(--paper)';
    }
    /* Stage-Wechsel: Zeile kurz warn-gelb blinken (CSS-Animation) */
    if (st.stage !== _lastStageShown) {
      _lastStageShown = st.stage;
      var strow = document.getElementById('stagerow');
      if (strow) { strow.classList.remove('hotflash'); void strow.offsetWidth; strow.classList.add('hotflash'); }
    }
    var html = '';
    for (var name in players) {
      html += '<div class="' + (name === myName ? 'me' : '') + '">● ' + name + '</div>';
    }
    playersEl.innerHTML = html || '';
  }

  /* ================= Eingabe (Keyboard + Debug-Overlay) ================= */
  var keys = {};
  var dbg = { steer: 0, throttle: 0, brake: 0, handbrake: false }; // debug.setInput() setzt diese
  var input = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    keys[e.code] = true;
    if (e.code === 'KeyN' && running) setNight(!night);
    if (e.code === 'KeyR' && running) respawnPlayer(myName);
    if (e.code === 'Escape' && running) stop();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  function readInput() {
    var kSteer = (keys.KeyA || keys.ArrowLeft ? -1 : 0) + (keys.KeyD || keys.ArrowRight ? 1 : 0);
    input.steer = clamp(kSteer + dbg.steer, -1, 1);
    input.throttle = (keys.KeyW || keys.ArrowUp || dbg.throttle > 0) ? 1 : 0;
    input.brake = (keys.KeyS || keys.ArrowDown || dbg.brake > 0) ? 1 : 0;
    input.handbrake = !!(keys.Space || dbg.handbrake);
    if (mpClient) mpClient.setInput(input);
  }

  /* ================= Kamera ================= */
  var camPos = new THREE.Vector3(0, 8, -14);
  var camTarget = new THREE.Vector3(0, 1, 0);
  function updateCamera(p, dt) {
    var back = 7.5, up = 3.2;
    var tx = p.d.x - Math.sin(p.d.rot) * back;
    var tz = p.d.z - Math.cos(p.d.rot) * back;
    var k = Math.min(1, dt * 5);
    camPos.x = lerp(camPos.x, tx, k);
    camPos.y = lerp(camPos.y, up, k);
    camPos.z = lerp(camPos.z, tz, k);
    camTarget.x = lerp(camTarget.x, p.d.x, Math.min(1, dt * 8));
    camTarget.z = lerp(camTarget.z, p.d.z, Math.min(1, dt * 8));
    if (shake > 0.001) {
      camPos.x += (Math.random() - 0.5) * shake;
      camPos.y += (Math.random() - 0.5) * shake * 0.6;
      camPos.z += (Math.random() - 0.5) * shake;
      shake *= Math.pow(0.02, dt);
    }
    camera.position.copy(camPos);
    camera.lookAt(camTarget.x, 1.1, camTarget.z);
    var spd = Math.hypot(p.d.vx, p.d.vz);
    var fov = clamp(52 + spd * 0.55, 52, 68);
    if (Math.abs(camera.fov - fov) > 0.1) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  /* ================= Multiplayer: Host-Seite ================= */
  var hostPeerIds = {}; // name -> peerId
  function hostStart(code, name) {
    myName = name;
    placePlayer(name, 0);
    mpHost = MP.createHost(code, {
      onJoin: function (peerId, pName) {
        var existing = hostPeerIds[pName];
        hostPeerIds[pName] = peerId;
        if (!players[pName]) placePlayer(pName, hostJoinIdx++);
        toast(pName + ' ist beigetreten');
        el('players');
      },
      onLeave: function (peerId) {
        var gone = null;
        for (var n in hostPeerIds) if (hostPeerIds[n] === peerId) gone = n;
        if (gone) { delete hostPeerIds[gone]; removePlayer(gone); toast(gone + ' ist gegangen'); }
      },
      onHit: function (peerId, part, impact) {
        var n = null;
        for (var nm in hostPeerIds) if (hostPeerIds[nm] === peerId) n = nm;
        if (!n) return;
        var p = players[n];
        if (!p) return;
        var r = p.ds.hit(part, Math.max(0, Math.min(100, impact)));
        if (r.stageChanged) toast(n + ': ' + STAGE_NAMES[p.ds.state.stage]);
      },
      onError: function (e) { mpStatus('Peer-Fehler: ' + (e && e.type || e)); }
    });
    /* Snapshot-Loop: simuliere Remote-Autos + sende Zustände */
    mpHost.startSnapshotLoop(function () {
      var cars = [];
      var me = players[myName];
      if (me) cars.push({
        id: myName, isHost: true, x: me.d.x, z: me.d.z, r: me.d.rot,
        v: Math.hypot(me.d.vx, me.d.vz), stage: me.ds.state.stage,
        exp: me.ds.state.exploded
      });
      for (var peerId in mpHost.players) {
        var pName = null;
        for (var nm in hostPeerIds) if (hostPeerIds[nm] === peerId) pName = nm;
        if (!pName) continue;
        var rp = players[pName];
        if (!rp) continue;
        cars.push({
          id: pName, x: rp.d.x, z: rp.d.z, r: rp.d.rot,
          v: Math.hypot(rp.d.vx, rp.d.vz), stage: rp.ds.state.stage,
          exp: rp.ds.state.exploded
        });
      }
      return cars;
    });
    /* Host simuliert Remote-Spieler jeden Frame (in loop) */
    mpHost._sim = true;
  }
  function hostSimulate(dt) {
    if (!mpHost) return;
    for (var peerId in mpHost.players) {
      var pName = null;
      for (var nm in hostPeerIds) if (hostPeerIds[nm] === peerId) pName = nm;
      if (!pName) continue;
      var p = players[pName];
      if (!p) continue;
      var pl = mpHost.players[peerId];
      var inp = pl.input;
      var stale = (Date.now() - pl.lastInput) > 4000;
      var mods = DAMAGE.performanceModifiers(p.ds.state);
      p._input = stale ? { steer: 0, throttle: 0, brake: 0, handbrake: false } : inp;
      if (inp.respawn) { respawnPlayer(pName); }
      var out = { impacts: [] };
      stepCar(p.d, stale ? { steer: 0, throttle: 0, brake: 0, handbrake: false } : inp, mods, dt, out);
      if (out.impacts.length) applyImpacts(p.ds, p.d, out.impacts);
      if (p.ds.state.exploded) { p.d.vx = 0; p.d.vz = 0; }
    }
  }

  /* ================= Multiplayer: Client-Seite ================= */
  var remoteTarget = {}; // name -> {x,z,r,stage,exp}
  function clientStart(code, name) {
    myName = name;
    placePlayer(name, 0);
    mpClient = MP.joinRoom(code, name, {
      onRemote: function (id, c) {
        if (!players[id]) placePlayer(id, 0, c.x, c.z, c.r);
        remoteTarget[id] = c;
      },
      onStatus: function (s) {
        mpStatus(s === 'connected' ? 'Verbunden ✔' : s);
      },
      onError: function (e) { mpStatus('Fehler: ' + (e && e.type || e)); }
    });
    mpClient.isConnected();
  }
  function clientSimulate(dt) {
    if (!mpClient) return;
    for (var name in remoteTarget) {
      var p = players[name];
      if (!p) continue;
      var t = remoteTarget[name];
      var k = Math.min(1, dt * 10);
      p.d.x = lerp(p.d.x, t.x, k);
      p.d.z = lerp(p.d.z, t.z, k);
      p.d.rot = angLerp(p.d.rot, t.r, k);
      p.d.vx = 0; p.d.vz = 0;
      if (p.ds.state.stage !== t.stage) {
        p.ds.state.stage = t.stage;
        CAR.applyDamageStage(p.car3d, t.stage, p.ds.state.seedBase);
      }
      if (t.exp) p.ds.state.exploded = true;
    }
  }

  /* ================= Start/Stop ================= */
  var running = false;
  var menuEl = el('menu'), hudEl = el('hud'), statusEl = el('mpStatus'), exitBtn = el('btnExit');
  function mpStatus(msg) { statusEl.textContent = msg; }

  function start(opts) {
    stop();
    myName = (opts.name || 'Racer').slice(0, 14);
    menuEl.setAttribute('hidden', '');
    menuEl.style.display = 'none';
    hudEl.removeAttribute('hidden');
    hudEl.style.display = 'block';
    exitBtn.style.display = 'block';
    running = true;
    camPos.set(SPAWNS[0].x - 8, 4, SPAWNS[0].z - 12);
    if (opts.mode === 'host') {
      var code = (opts.code || (String.fromCharCode(65 + Math.random() * 26 | 0) + Math.random().toString(36).slice(2, 5))).toUpperCase().slice(0, 6);
      el('inpCode').value = code;
      var rcRow = el('roomCodeRow');
      if (rcRow) rcRow.hidden = false;
      el('roomCode').textContent = code;
      hostStart(code, myName);
      mpStatus('Warte auf Spieler… (Code weitergeben)');
    } else if (opts.mode === 'join') {
      clientStart(opts.code.toUpperCase(), myName);
    } else {
      placePlayer(myName, 0);
    }
    audio.init();
  }
  function stop() {
    running = false;
    if (mpHost) { try { mpHost.stop(); } catch (e) {} mpHost = null; }
    if (mpClient) { try { mpClient.stop(); } catch (e) {} mpClient = null; }
    hostPeerIds = {};
    for (var name in players) removePlayer(name);
    remoteTarget = {};
    menuEl.removeAttribute('hidden');
    menuEl.style.display = 'flex';
    hudEl.setAttribute('hidden', '');
    hudEl.style.display = 'none';
    exitBtn.style.display = 'none';
    audio.off();
  }
  el('bSolo').addEventListener('click', function () { start({ mode: 'solo', name: el('inpName').value || 'Racer' }); });
  el('bHost').addEventListener('click', function () {
    el('roomCode').textContent = '';
    start({ mode: 'host', name: el('inpName').value || 'Racer' });
  });
  el('bJoinGo').addEventListener('click', function () {
    var code = (el('inpCode').value || '').trim();
    if (!code) { mpStatus('Code eingeben!'); return; }
    start({ mode: 'join', code: code, name: el('inpName').value || 'Racer' });
  });
  exitBtn.addEventListener('click', function () { stop(); });

  /* ================= Haupt-Loop ================= */
  var clock = new THREE.Clock();
  function tick() {
    requestAnimationFrame(tick);
    var dt = Math.min(clock.getDelta(), 0.05);
    if (!running) { renderer.render(scene, camera); return; }
    readInput();

    if (mpHost) hostSimulate(dt);
    if (mpClient) clientSimulate(dt);

    /* Eigener Spieler: lokale Simulation (Client-Prediction) */
    var me = players[myName];
    if (me) {
      me._input = input;
      var mods = DAMAGE.performanceModifiers(me.ds.state);
      var out = { impacts: [] };
      if (!me.ds.state.exploded) {
        stepCar(me.d, input, mods, dt, out);
      } else { me.d.vx = 0; me.d.vz = 0; }
      if (out.impacts.length) {
        applyImpacts(me.ds, me.d, out.impacts);
        out.impacts.forEach(function (imp) {
          if (imp.impact > 3) {
            spawnSparks(imp.x, 0.7, imp.z, Math.min(24, imp.impact * 2), imp.impact);
            shake = Math.max(shake, Math.min(0.5, imp.impact * 0.05));
          }
          if (imp.impact > 8 && G.FX) {
            G.FX.debrisBurst(scene, new THREE.Vector3(imp.x, 0.7, imp.z), { count: 6, size: 0.1, speed: 4, color: 0x8a8f98 });
          }
          if (mpClient) {
            var part = imp.side === 'cone' ? 'body' : pickPart(imp, me.d.rot);
            var hp = Math.max(0, (imp.impact - 2.0) * 1.6);
            if (hp > 0.3) mpClient.sendHit(part, hp, { x: me.d.x, z: me.d.z });
          }
        });
      }
    }

    /* Geparkte Autos: lokale Damage-Auswertung */
    parked.forEach(function (pk) {
      if (pk._lastHit) {
        var part = pk._lastHit.nx > 0.4 ? 'doorR' : pk._lastHit.nz > 0.4 ? 'bumperF' : pk._lastHit.nz < -0.4 ? 'bumperR' : 'doorL';
        pk.ds.hit(part, Math.max(0, (pk._lastHit.impact - 2.0) * 1.6));
        if (pk._lastHit.impact > 3) {
          spawnSparks(pk.x, 0.7, pk.z, 10, pk._lastHit.impact);
          shake = Math.max(shake, 0.3);
        }
        pk._lastHit = null;
      }
      pk.ds.tick(dt, function (state, ev) {
        if (ev === 'explode') explode(pk.x, 0.6, pk.z);
      });
    });

    /* Hütchen-Physik */
    cones.forEach(function (cn) {
      if (!cn.flying) return;
      cn.vy -= 9.8 * dt;
      cn.x += cn.vx * dt; cn.z += cn.vz * dt;
      cn.mesh.position.y = Math.max(0.24, cn.mesh.position.y + cn.vy * dt);
      cn.mesh.rotation.y += cn.spin * dt;
      cn.mesh.rotation.x += cn.spin * dt * 0.6;
      if (cn.mesh.position.y <= 0.24) { cn.vy *= -0.35; cn.vx *= 0.82; cn.vz *= 0.82; cn.spin *= 0.8; }
      if (cn.flying && Math.hypot(cn.vx, cn.vz) < 0.15 && cn.mesh.position.y <= 0.25) cn.flying = false;
    });

    /* Damage-Ticks + FX für alle Spieler-Autos */
    for (var name in players) {
      var p = players[name];
      damageEvents(p, dt);
      fxFor(p, dt);
      carSync(p);
    }

    updateDebris(dt);
    smokeSys.update(dt);
    fireSys.update(dt);
    sparkSys.update(dt);
    if (G.FX) G.FX.update(dt);

    if (me) {
      updateCamera(me, dt);
      updateHUD(me);
      drawMap();
      audio.engine(Math.hypot(me.d.vx, me.d.vz), input.throttle);
    }
    renderer.render(scene, camera);
  }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();
  tick();

  /* ================= Debug-API (Tests) ================= */
  G.GAME = {
    start: start,
    stop: stop,
    get running() { return running; },
    debug: {
      state: function () {
        var me = players[myName];
        if (!me) return null;
        return {
          x: me.d.x, z: me.d.z, rot: me.d.rot,
          vx: me.d.vx, vz: me.d.vz,
          stage: me.ds.state.stage,
          hp: JSON.parse(JSON.stringify(me.ds.state.hp)),
          exploded: me.ds.state.exploded
        };
      },
      setInput: function (i) { Object.assign(dbg, i); },
      crash: function (impact) {
        var me = players[myName];
        if (!me) return null;
        var r = me.ds.hit('bumperF', impact || 12);
        return { stageChanged: r.stageChanged, stage: me.ds.state.stage };
      },
      hitPart: function (part, impact) {
        var me = players[myName];
        if (!me) return null;
        var r = me.ds.hit(part, impact || 10);
        return { stageChanged: r.stageChanged, stage: me.ds.state.stage };
      },
      wreck: function () {
        var me = players[myName];
        if (!me) return null;
        Object.keys(DAMAGE.PART_HP).forEach(function (p) { me.ds.hit(p, 40); });
        return { stage: me.ds.state.stage, burning: me.ds.state.burning };
      },
      respawn: function () { respawnPlayer(myName); },
      setNight: setNight,
      players: function () { return Object.keys(players); },
      sceneStats: function () {
        var meshes = 0;
        scene.traverse(function (o) { if (o.isMesh) meshes++; });
        return { meshes: meshes, colliders: colliders.length, cones: cones.length, parked: parked.length };
      },
      setCam: function (x, y, z, tx, ty, tz) {
        camera.position.set(x, y, z);
        camera.lookAt(tx === undefined ? 0 : tx, ty === undefined ? 0 : ty, tz === undefined ? 0 : tz);
      },
      graph: function () {
        var out = [];
        scene.children.forEach(function (c) {
          var n = 0;
          if (c.traverse) c.traverse(function (o) { n++; });
          out.push({ t: c.type, name: c.name || '', visible: c.visible, nodes: n });
        });
        return out;
      }
    }
  };
})(window);
