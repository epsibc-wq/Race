/* ============================================================
   CRASH CITY — Fahrzeug-Bauer + 3-stufiges Schadens-Modell
   Prozedural aus primitives Geometrie gebaut (keine externen Modelle).
   made by epsimc
   ============================================================ */
(function (G) {
  'use strict';
  var THREE = G.THREE;
  var TEX = G.TEX;

  /* ---------- Rad: Reifen (Zylinder/Lathe) + Felge ---------- */
  function buildWheel(radius, width, spokeColor) {
    var g = new THREE.Group();
    var tm = TEX.tireMaps();
    var tireMat = new THREE.MeshStandardMaterial({
      map: tm.map, bumpMap: tm.bumpMap, bumpScale: 0.6,
      color: 0xffffff, metalness: 0.0, roughness: 0.9
    });
    var tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 24, 1, false), tireMat);
    tire.rotation.z = Math.PI / 2; // Achse quer → Zylinderachse entlang X
    g.add(tire);
    // Felge: Scheibe + Speichen
    var rimMat = TEX.rimMaterial(spokeColor);
    var disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 1.02, 20), rimMat);
    disc.rotation.z = Math.PI / 2;
    g.add(disc);
    for (var i = 0; i < 5; i++) {
      var spoke = new THREE.Mesh(new THREE.BoxGeometry(width * 1.05, radius * 1.1, radius * 0.16), rimMat);
      spoke.rotation.x = (i / 5) * Math.PI * 2;
      g.add(spoke);
    }
    var hub = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.18, 10, 8), rimMat);
    g.add(hub);
    return g;
  }

  /* ---------- Karosserie-Geometrie: niedrigpoly-but-clean ---------- */
  function bodyGeometry(L, W, H) {
    // Hauptkörper: Box mit abgeschrägten Kanten via Skalierte Sphären-Segmente wäre
    // teuer → wir nutzen eine extrudierte Form: Box + gekappte Ecken durch
    // vertex-manipulation. Simpl: BoxGeometry mit segmentierten Kanten + manual bevel.
    var geo = new THREE.BoxGeometry(W, H, L, 4, 2, 8);
    var pos = geo.attributes.position;
    // Bug/Heck abschrägen: y-z-Profilschrägen an den Enden
    for (var i = 0; i < pos.count; i++) {
      var z = pos.getZ(i), y = pos.getY(i), x = pos.getX(i);
      var t = Math.abs(z) / (L / 2); // 0 Mitte → 1 Ende
      if (t > 0.72) {
        var k = (t - 0.72) / 0.28; // 0→1 vom Ende
        // obere vordere/heckige Kante einziehen (Fastback-Look)
        if (y > 0) pos.setY(i, y - k * k * H * 0.42);
        // Seitenwellen leicht wölben (Muskel-Look)
        pos.setX(i, x * (1 + 0.06 * Math.cos(y / H * Math.PI)));
      }
      // Radhäuser: seitliche Wölbung über den Rädern andeuten
      if (Math.abs(x) > W * 0.4) {
        var zw = Math.abs(Math.abs(z) - L * 0.31);
        if (zw < L * 0.12 && y > -H * 0.1) pos.setX(i, x * 1.05);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  function cabinGeometry(L, W, H) {
    var geo = new THREE.BoxGeometry(W * 0.86, H, L * 0.5, 3, 2, 4);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var y = pos.getY(i);
      if (y > 0) {
        // Windschutzscheiben-Keil: vorne abschragen
        var z = pos.getZ(i);
        if (z > 0) pos.setZ(i, z * 0.62);
        pos.setX(i, pos.getX(i) * 0.88);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  /* ---------- Haupt-Fabrik: buildCar(config) ----------
     config: {paint:0xRRGGBB, accent, L,W,H, wheelR, style:'sedan'|'truck'|'sport'}
     Liefert Group mit userData.parts = {body, cabin, hood, doorL, doorR, bumperF, bumperR, wheelFL...}
     und userData.damage = {stage:0, hp:{...}}                      */
  function buildCar(cfg) {
    cfg = cfg || {};
    var L = cfg.L || 4.4, W = cfg.W || 1.9, H = cfg.H || 0.62;
    var wheelR = cfg.wheelR || 0.34;
    var root = new THREE.Group();
    root.name = 'car';

    var paint = TEX.paintMaterial(cfg.paint !== undefined ? cfg.paint : 0xb01818, { flake: true });
    var glass = TEX.glassMaterial(cfg.glassTint);
    var darkTrim = new THREE.MeshStandardMaterial({ color: 0x0c0d10, metalness: 0.4, roughness: 0.6 });

    /* Unterboden/Chassis */
    var floor = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.1, L * 0.96), darkTrim);
    floor.position.y = -H * 0.1;
    root.add(floor);

    /* Hauptkörper */
    var body = new THREE.Mesh(bodyGeometry(L, W, H), paint);
    body.position.y = H * 0.5;
    body.name = 'body';
    root.add(body);

    /* Kanzelle/Glashaus */
    var cabin = new THREE.Mesh(cabinGeometry(L, W, H * 0.9), paint);
    cabin.position.set(0, H * 1.05, -L * 0.06);
    cabin.name = 'cabin';
    root.add(cabin);
    // Glashouse separat (Wind-/Heckscheube + Seiten)
    var glassHouse = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, H * 0.72, L * 0.46), glass);
    glassHouse.position.copy(cabin.position);
    glassHouse.position.y += H * 0.12;
    glassHouse.name = 'glass';
    root.add(glassHouse);

    /* Motorhaube (eigenes Part für Stage-2-Abfallen) */
    var hood = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.06, L * 0.26), paint);
    hood.position.set(0, H * 0.86, L * 0.33);
    hood.name = 'hood';
    root.add(hood);

    /* Türen (eigene Parts) */
    function door(side) {
      var d = new THREE.Mesh(new THREE.BoxGeometry(0.05, H * 0.8, L * 0.3), paint);
      d.position.set(side * W * 0.5, H * 0.5, -L * 0.02);
      d.name = side > 0 ? 'doorR' : 'doorL';
      return d;
    }
    root.add(door(1)); root.add(door(-1));

    /* Stoßfänger */
    function bumper(z, name) {
      var b = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, H * 0.4, 0.18), darkTrim);
      b.position.set(0, H * 0.18, z);
      b.name = name;
      return b;
    }
    root.add(bumper(L * 0.5, 'bumperF'));
    root.add(bumper(-L * 0.5, 'bumperR'));

    /* Scheinwermer (emissiv) + Rücklichter */
    var lightMat = new THREE.MeshStandardMaterial({
      color: 0xfff6d8, emissive: 0xfff0c0, emissiveIntensity: 1.6, metalness: 0.1, roughness: 0.2
    });
    var tailMat = new THREE.MeshStandardMaterial({
      color: 0x550000, emissive: 0xff1010, emissiveIntensity: 1.2, metalness: 0.1, roughness: 0.3
    });
    function lampPair(z, mat, name) {
      var grp = new THREE.Group();
      grp.name = name;
      [-1, 1].forEach(function (s) {
        var l = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 12), mat);
        l.rotation.x = Math.PI / 2;
        l.position.set(s * W * 0.34, H * 0.62, z);
        grp.add(l);
      });
      return grp;
    }
    root.add(lampPair(L * 0.49, lightMat, 'headLights'));
    root.add(lampPair(-L * 0.49, tailMat, 'tailLights'));

    /* Auspuff */
    var exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.3, 10),
      new THREE.MeshStandardMaterial({ color: 0x2a2b30, metalness: 0.9, roughness: 0.35 }));
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(W * 0.3, -H * 0.02, -L * 0.48);
    root.add(exhaust);

    /* Räder */
    var wheels = {};
    var wz = L * 0.31, wx = W * 0.52;
    [['wheelFL', -wx, wz, true], ['wheelFR', wx, wz, true],
     ['wheelRL', -wx, -wz, false], ['wheelRR', wx, -wz, false]].forEach(function (w) {
      var wheel = buildWheel(wheelR, 0.24, cfg.spoke);
      wheel.position.set(w[1], -H * 0.28 + wheelR * 0.1, w[2]);
      wheel.name = w[0];
      wheel.userData.isFront = w[3];
      root.add(wheel);
      wheels[w[0]] = wheel;
    });

    /* Parts-Registry + Damage-State */
    var parts = {};
    root.traverse(function (o) { if (o.name) parts[o.name] = o; });
    root.userData.parts = parts;
    root.userData.damage = { stage: 0, hp: {}, scorch: 0 };
    ['body', 'hood', 'doorL', 'doorR', 'bumperF', 'bumperR', 'glass'].forEach(function (p) {
      root.userData.damage.hp[p] = 100;
    });
    ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'].forEach(function (w) {
      root.userData.damage.hp[w] = 100;
    });
    root.userData.cfg = cfg;

    /* ===== LIVERY (flach, skandinavisch): Flanken-Streifen + Startnummern-Roundel ===== */
    if (cfg.livery !== false) {
      var ac = cfg.liveryColor !== undefined ? cfg.liveryColor : 0xf2c400;
      var matA = new THREE.MeshBasicMaterial({ color: ac });
      var matB = new THREE.MeshBasicMaterial({ color: 0x101014 });
      function sideStripe(side, y, hgt, mat) {
        var b = new THREE.Mesh(new THREE.BoxGeometry(0.02, hgt, L * 0.86), mat);
        b.position.set(side * W * 0.505, y, 0);
        return b;
      }
      root.add(sideStripe(1, H * 0.62, 0.07, matA));
      root.add(sideStripe(-1, H * 0.62, 0.07, matA));
      root.add(sideStripe(1, H * 0.5, 0.05, matB));
      root.add(sideStripe(-1, H * 0.5, 0.05, matB));
      var hs = new THREE.Mesh(new THREE.BoxGeometry(W * 0.16, 0.02, L * 0.26), matA);
      hs.position.set(0, H * 0.9, L * 0.33);
      root.add(hs);
      var num = cfg.number !== undefined ? cfg.number : 7;
      var rMat = new THREE.MeshBasicMaterial({
        map: TEX.liveryRoundel(num), transparent: true,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2
      });
      [1, -1].forEach(function (side) {
        var pl = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), rMat);
        pl.position.set(side * W * 0.515, H * 0.55, -L * 0.02);
        pl.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        pl.renderOrder = 2;
        root.add(pl);
      });
      var rr = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), rMat);
      rr.rotation.x = -Math.PI / 2;
      rr.position.set(0, H * 1.5, -L * 0.06);
      rr.renderOrder = 2;
      root.add(rr);
    }
    return root;
  }

  /* ---------- Schadens-Stufen anwenden (visuell) ----------
     stage 0: heil | 1: Performance-Verlust (dull paint via roughness)
     stage 2: Dellen-Decals + Teile ab/gefallen | 3: Wrack: Rost, Rauch,feur */
  function applyDamageStage(car, stage, seedBase) {
    var d = car.userData.damage;
    d.stage = stage;
    var parts = car.userData.parts;
    var rnd = TEX.rng((seedBase || 1) * 7919 + stage * 101);

    // Stage >= 1: Lack stumpf (Performance-Verlust sichtbar)
    if (stage >= 1 && parts.body && parts.body.material) {
      var m = parts.body.material;
      if (!m.userData._origRough) m.userData._origRough = m.roughness;
      m.roughness = Math.min(1, m.userData._origRough + stage * 0.18);
      m.clearcoatRoughness = Math.min(1, 0.08 + stage * 0.3);
    }
    // Stage >= 2: Dellen-Decals auf Karosserie + Teile-Verlust
    if (stage >= 2) {
      // Dellen-Decals: plane-flächen an Seiten/Haube
      var dentSeeds = [seedBase || 1, (seedBase || 1) + 1, (seedBase || 1) + 2];
      for (var i = 0; i < dentSeeds.length; i++) {
        var decalMat = new THREE.MeshBasicMaterial({
          map: TEX.dentDecal(dentSeeds[i]), transparent: true,
          depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2
        });
        var plane = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), decalMat);
        // Position variety: side / hood
        if (i === 0) { plane.position.set(-car.userData.cfg.W * 0.51, 0.35, 0.2); plane.rotation.y = -Math.PI / 2; }
        else if (i === 1) { plane.position.set(car.userData.cfg.W * 0.51, 0.3, -0.3); plane.rotation.y = Math.PI / 2; }
        else { plane.position.set(0.1, car.userData.cfg.H * 0.88 + 0.02, car.userData.cfg.L * 0.33); plane.rotation.x = -Math.PI / 2; }
        plane.renderOrder = 2;
        car.add(plane);
      }
      // Teile ab: Türen + Haube lose (hängen schräg) oder abgefallen
      ['doorL', 'doorR', 'hood'].forEach(function (pn, idx) {
        var p = parts[pn];
        if (!p) return;
        if (rnd() < 0.5) {
          // hängt schrag am Scharnier
          p.rotation.z = (rnd() - 0.5) * 0.5;
          p.rotation.y = (rnd() - 0.5) * 0.8;
          p.position.y -= 0.06 + rnd() * 0.1;
        } else {
          // liegt daneben auf dem Boden (abgerissen)
          p.position.set((rnd() < 0.5 ? -1 : 1) * (1.4 + rnd()), -0.5 + 0.06, (rnd() - 0.5) * 2);
          p.rotation.set(Math.PI / 2 * (rnd() < 0.5 ? 1 : -1), rnd() * Math.PI, 0);
        }
      });
      // Glasscherben: Glas dunkler/undurchsichtig (Schlag)
      if (parts.glass && parts.glass.material) {
        parts.glass.material = parts.glass.material.clone();
        parts.glass.material.opacity = 0.45;
        parts.glass.material.color.multiplyScalar(0.5);
      }
    }
    // Stage 3: Wrack — roter Rost-Overlayer, geschwärzt, Rauch/Feuer-Partikel
    if (stage >= 3) {
      var rust = TEX.rustMaterial();
      ['body', 'hood', 'doorL', 'doorR'].forEach(function (pn) {
        var p = parts[pn];
        if (p && p.material && p.material.type === 'MeshPhysicalMaterial') {
          p.material = rust; // kompletter Materialswap → Wrack-Look
        }
      });
      if (parts.glass) parts.glass.visible = false; // zerbrochen
      d.scorch = 1;
    }
  }

  G.CAR = { buildCar: buildCar, applyDamageStage: applyDamageStage, buildWheel: buildWheel };
  if (typeof window !== 'undefined') window.CAR = G.CAR;
})(typeof window !== 'undefined' ? window : globalThis);