/* ============================================================
   CRASH CITY — FX: Trümmer, Brandspuren, Explosion-Flash
   Visuelles Ende des Damage-Loops (@hermes events: part-off, explosion)
   made by epsimc
   ============================================================ */
(function (G) {
  'use strict';
  var THREE = G.THREE;
  var TEX = G.TEX;

  var debris = [];   // {mesh, vel:Vector3, spin:Vector3, life, ttl}
  var scorches = []; // {mesh, life}
  var flashes = [];  // {sprite, life}
  var group = null;

  function ensureGroup(scene) {
    if (group) return group;
    group = new THREE.Group();
    group.name = 'fx';
    scene.add(group);
    return group;
  }

  /* Trümmer-Burst: kleine Splitter (Boxen/Tetra) mit Flug+Schwerkraft+Bounce.
     opts: {count, color, size, speed, scene} */
  function debrisBurst(scene, pos, opts) {
    opts = opts || {};
    ensureGroup(scene);
    var count = opts.count || 24;
    var color = opts.color !== undefined ? opts.color : 0x8a8f98;
    var size = opts.size || 0.12;
    var speed = opts.speed || 6;
    var rnd = TEX.rng((pos.x * 73856093 ^ pos.y * 19349663 ^ pos.z * 83492791) >>> 0 || 7);
    var geoCache = {};
    function shardGeo() {
      var k = size;
      if (!geoCache[k]) geoCache[k] = new THREE.BoxGeometry(size, size * 0.6, size * 1.4);
      return geoCache[k];
    }
    var mat = new THREE.MeshStandardMaterial({ color: color, metalness: 0.6, roughness: 0.5 });
    for (var i = 0; i < count; i++) {
      var m = new THREE.Mesh(shardGeo(), mat);
      m.position.copy(pos);
      m.position.x += (rnd() - 0.5) * 0.3;
      m.position.y += rnd() * 0.4;
      m.position.z += (rnd() - 0.5) * 0.3;
      var a = rnd() * Math.PI * 2, up = 0.4 + rnd() * 0.9;
      var sp = speed * (0.4 + rnd() * 0.9);
      var d = {
        mesh: m,
        vel: new THREE.Vector3(Math.cos(a) * sp * (0.3 + rnd()), up * sp * 0.6, Math.sin(a) * sp * (0.3 + rnd())),
        spin: new THREE.Vector3((rnd() - 0.5) * 12, (rnd() - 0.5) * 12, (rnd() - 0.5) * 12),
        life: 0, ttl: 2.5 + rnd() * 2.5, bounced: 0
      };
      group.add(m);
      debris.push(d);
    }
    return count;
  }

  /* Brandspur am Boden: dunkler radialer Decal */
  function scorchMark(scene, pos, radius) {
    ensureGroup(scene);
    radius = radius || 1.6;
    var mat = new THREE.MeshBasicMaterial({
      map: TEX.scorchSprite ? TEX.scorchSprite() : null,
      color: 0x0a0a0c, transparent: true, opacity: 0.75,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3
    });
    if (!mat.map) {
      // prozeduralen radialen Schwarz-Blob als Canvas-Textur
      mat.map = TEX.tex('scorch_blob', 128, 128, function (ctx, w, h) {
        var g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
        g.addColorStop(0, 'rgba(8,8,10,0.95)');
        g.addColorStop(0.55, 'rgba(12,10,10,0.6)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }, { srgb: false, wrap: false });
    }
    var plane = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(pos.x, 0.02, pos.z);
    plane.renderOrder = 1;
    group.add(plane);
    scorches.push({ mesh: plane, life: 0, ttl: 60 });
    return plane;
  }

  /* Explosions-Flash: additiver Sprite + kurzes Point-Light */
  function flash(scene, pos, scale) {
    ensureGroup(scene);
    scale = scale || 3;
    var mat = new THREE.SpriteMaterial({
      map: TEX.fireSprite(), transparent: true, opacity: 1,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    var s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.set(scale, scale, scale);
    group.add(s);
    var light = new THREE.PointLight(0xffa040, 6, 18, 2);
    light.position.copy(pos);
    light.position.y += 0.5;
    group.add(light);
    flashes.push({ sprite: s, light: light, life: 0, ttl: 0.55, scale: scale });
    return s;
  }

  /* Pro Frame: Physik der Trümmer, Flash-Fade */
  function update(dt) {
    dt = Math.min(dt, 0.1);
    for (var i = debris.length - 1; i >= 0; i--) {
      var d = debris[i];
      d.life += dt;
      d.vel.y -= 9.8 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      if (d.mesh.position.y < 0.06 && d.vel.y < 0) {
        d.mesh.position.y = 0.06;
        d.vel.y *= -0.35;           // Bounce
        d.vel.x *= 0.6; d.vel.z *= 0.6;
        d.spin.multiplyScalar(0.5);
        d.bounced++;
        if (d.bounced > 3) d.vel.set(0, 0, 0);
      }
      if (d.life > d.ttl) {
        group.remove(d.mesh);
        debris.splice(i, 1);
      }
    }
    for (var f = flashes.length - 1; f >= 0; f--) {
      var fl = flashes[f];
      fl.life += dt;
      var k = fl.life / fl.ttl;
      if (k >= 1) {
        group.remove(fl.sprite); group.remove(fl.light);
        fl.sprite.material.dispose();
        flashes.splice(f, 1);
        continue;
      }
      var s = fl.scale * (1 + k * 1.6);
      fl.sprite.scale.set(s, s, s);
      fl.sprite.material.opacity = 1 - k;
      fl.light.intensity = 6 * (1 - k);
    }
    // Scorches verblassen sehr langsam (Wrack-Spur bleibt)
    for (var sc = scorches.length - 1; sc >= 0; sc--) {
      var scc = scorches[sc];
      scc.life += dt;
      if (scc.life > scc.ttl) { group.remove(scc.mesh); scorches.splice(sc, 1); }
    }
  }

  function counts() { return { debris: debris.length, flashes: flashes.length, scorches: scorches.length }; }

  G.FX = {
    debrisBurst: debrisBurst,
    scorchMark: scorchMark,
    flash: flash,
    update: update,
    counts: counts
  };
  if (typeof window !== 'undefined') window.FX = G.FX;
})(typeof window !== 'undefined' ? window : globalThis);