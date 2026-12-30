/* ============================================================
   CRASH CITY — prozedurale PBR-Textur-Bibliothek
   100% eigene Laufzeit-Generierung (Canvas), keine externen Assets.
   made by epsimc
   ============================================================ */
(function (G) {
  'use strict';

  var cache = new Map();
  var THREE = G.THREE;

  function rngFactory(seed) {
    var s = seed >>> 0 || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  /* Kern: Textur aus Zeichen-Funktion, mit Cache + korrektem Encoding.
     opts: {srgb:bool, repeat:[x,y], aniso:int, wrap:bool, filter:bool} */
  function tex(key, w, h, draw, opts) {
    opts = opts || {};
    if (cache.has(key)) return cache.get(key);
    var c = makeCanvas(w, h);
    var ctx = c.getContext('2d');
    draw(ctx, w, h);
    var t = new THREE.CanvasTexture(c);
    if (opts.srgb !== false) t.encoding = THREE.sRGBEncoding;
    t.wrapS = t.wrapT = opts.wrap === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
    t.anisotropy = opts.aniso || 8;
    t.needsUpdate = true;
    cache.set(key, t);
    return t;
  }

  /* Pixel-Korn-Helfer:füllt ein ImageData mit Rauschen + Basisfarbe */
  function grain(ctx, w, h, base, amp, seed, alphaMask) {
    var rnd = rngFactory(seed);
    var img = ctx.createImageData(w, h);
    var d = img.data;
    for (var i = 0; i < w * h; i++) {
      var n = (rnd() - 0.5) * 2 * amp;
      var o = i * 4;
      if (alphaMask) {
        d[o] = base[0] + n; d[o + 1] = base[1] + n; d[o + 2] = base[2] + n;
        d[o + 3] = alphaMask[i];
      } else {
        d[o] = base[0] + n; d[o + 1] = base[1] + n; d[o + 2] = base[2] + n; d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function blob(ctx, x, y, rx, ry, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.scale(rx, ry);
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function randomWalkCrack(ctx, x, y, len, angle, width, color, rnd, branches) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    var a = angle;
    for (var i = 0; i < len; i++) {
      a += (rnd() - 0.5) * 0.7;
      x += Math.cos(a) * 4;
      y += Math.sin(a) * 4;
      ctx.lineTo(x, y);
      if (branches && rnd() < 0.04) {
        randomWalkCrack(ctx, x, y, len * 0.3, a + (rnd() < 0.5 ? 1 : -1) * 1.2, width * 0.6, color, rnd, 0);
      }
    }
    ctx.stroke();
  }

  /* ================== ASPHALT (PBR-Paare) ================== */
  /* Liefert {map, roughnessMap, normalScale-Quelle via bumpMap} */
  function asphaltMaps(size, seed, night) {
    size = size || 512;
    var key = 'asphalt' + size + '_' + seed + (night ? '_n' : '');
    if (cache.has(key + '_set')) return cache.get(key + '_set');

    var albedo = tex(key + '_alb', size, size, function (ctx, w, h) {
      var rnd = rngFactory(seed);
      grain(ctx, w, h, night ? [26, 27, 33] : [56, 55, 54], 12, seed);
      // dunkle/helle Patches (Schmutz, Flickungen)
      for (var i = 0; i < 90; i++) {
        var x = rnd() * w, y = rnd() * h;
        var dark = rnd() < 0.6;
        blob(ctx, x, y, 8 + rnd() * 40, 6 + rnd() * 30, rnd() * Math.PI,
          dark ? 'rgba(30,29,28,0.3)' : 'rgba(96,94,90,0.14)', 1);
      }
      // feines Steinkorn: helle Punkte (dezent, kein Kies-Look)
      for (var j = 0; j < 2600; j++) {
        var px = rnd() * w, py = rnd() * h, r = rnd() * 1.2 + 0.3;
        var v = 62 + rnd() * 46;
        blob(ctx, px, py, r, r, 0, 'rgba(' + v + ',' + v + ',' + (v + 2) + ',' + (0.1 + rnd() * 0.22) + ')', 1);
      }
      // Random-Walk-Risse
      for (var k = 0; k < 7; k++) {
        randomWalkCrack(ctx, rnd() * w, rnd() * h, 40 + rnd() * 80, rnd() * Math.PI * 2,
          1 + rnd() * 1.6, 'rgba(12,12,14,0.75)', rnd, true);
      }
      if (night) {
        // Nacht-Kühlton nur als subtile Grundfärbung (keine tiled Bänder!)
        ctx.globalAlpha = 0.06;
        ctx.fillStyle = '#1a2a4a';
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
      }
    }, { srgb: true });

    // RoughnessMap: nasse/fahle Stellen = glänzender (dunkel in roughness),
    // grobes Korn = rau (hell). Linear-encoding für Masken!
    var rough = tex(key + '_rgh', size, size, function (ctx, w, h) {
      var rnd = rngFactory(seed + 77);
      grain(ctx, w, h, [200, 200, 200], 40, seed + 77);
      for (var i = 0; i < 26; i++) {
        // polierte Fahrspuren (runtergeriebener Asphalt) → niedrigere Roughness
        blob(ctx, rnd() * w, rnd() * h, 20 + rnd() * 60, 8 + rnd() * 24, 0,
          'rgba(90,90,90,0.5)', 1);
      }
      // Risse =-rau (sehr hell in der RoughnessMap)
      for (var k = 0; k < 7; k++) {
        randomWalkCrack(ctx, rnd() * w, rnd() * h, 40 + rnd() * 80, rnd() * Math.PI * 2,
          2 + rnd() * 2, 'rgba(255,255,255,0.8)', rnd, true);
      }
    }, { srgb: false });

    // bumpMap aus dem Albedo-Höhenimpression (grain + risse)
    var bump = tex(key + '_bmp', size, size, function (ctx, w, h) {
      var rnd = rngFactory(seed + 5);
      grain(ctx, w, h, [128, 128, 128], 60, seed + 5);
      for (var k = 0; k < 7; k++) {
        randomWalkCrack(ctx, rnd() * w, rnd() * h, 40 + rnd() * 80, rnd() * Math.PI * 2,
          2, 'rgba(30,30,30,0.9)', rnd, true);
      }
      for (var i = 0; i < 1500; i++) {
        var v = rnd() < 0.5 ? 40 : 220;
        blob(ctx, rnd() * w, rnd() * h, rnd() * 1.6 + 0.4, rnd() * 1.6 + 0.4, 0,
          'rgba(' + v + ',' + v + ',' + v + ',0.5)', 1);
      }
    }, { srgb: false });

    var set = { map: albedo, roughnessMap: rough, bumpMap: bump };
    cache.set(key + '_set', set);
    return set;
  }

  /* ================== FAHRSTRASSE (Markierungen) ================== */
  /* map mit Mittellinie/Fahrspänen; repeat entlang der Straße */
  function roadStripes(kind, night) {
    // kind: 'mid' (Mittellinie), 'lane' (Spur), 'cross' (Zebrastreifen), 'stop'
    var key = 'road_' + kind + (night ? '_n' : '');
    if (cache.has(key)) return cache.get(key);
    var t = tex(key, 256, 256, function (ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      var line = night ? '#9fd8ff' : '#e8e4d8';
      ctx.fillStyle = line;
      if (kind === 'mid') {
        // gestrichelte gelbe Mittellinie (vertikal = Fahrtrichtung)
        ctx.fillStyle = night ? '#ffd76a' : '#e6c34a';
        ctx.fillRect(w / 2 - 5, 20, 10, h * 0.45);
      } else if (kind === 'lane') {
        ctx.fillRect(w / 2 - 4, 0, 8, h * 0.6);
      } else if (kind === 'cross') {
        for (var i = 0; i < 6; i++) ctx.fillRect(10 + i * (w / 6), 30, w / 6 - 18, h - 60);
      } else if (kind === 'stop') {
        ctx.fillRect(20, h / 2 - 10, w - 40, 20);
      }
      // Abnutzung: Streifen leicht abgefahren (alpha-Fleckchen)
      var rnd = rngFactory(kind.length * 31 + 7);
      ctx.globalCompositeOperation = 'destination-out';
      for (var j = 0; j < 120; j++) {
        blob(ctx, rnd() * w, rnd() * h, rnd() * 3 + 0.5, rnd() * 2 + 0.5, 0, 'rgba(0,0,0,' + (0.2 + rnd() * 0.5) + ')', 1);
      }
      ctx.globalCompositeOperation = 'source-over';
    }, { srgb: true, wrap: false });
    cache.set(key, t);
    return t;
  }

  /* ================== FAHRZEUGLACK (Karosserie) ================== */
  /* MeshPhysicalMaterial mit Clearcoat = echter Klarlack-Look ohne Transmission-Kosten.
     roughnessMap = Metallflake-Korn (sehr feines Hochfrequenz-Rauschen). */
  function paintMaterial(colorHex, opts) {
    opts = opts || {};
    var key = 'paint_' + colorHex + '_' + (opts.flake ? 1 : 0);
    if (cache.has(key)) return cache.get(key);

    var flakeMap = tex('paintflake', 256, 256, function (ctx, w, h) {
      var rnd = rngFactory(4242);
      // Basis: mittlere Roughness + extrem feines Flake-Korn
      var img = ctx.createImageData(w, h);
      var d = img.data;
      for (var i = 0; i < w * h; i++) {
        var o = i * 4;
        var v = 120 + (rnd() - 0.5) * 70; // grobes Korn → leichte Hochglanz-Streuung
        if (rnd() < 0.02) v = 250; // vereinzelte helle Flake
        d[o] = v; d[o + 1] = v; d[o + 2] = v; d[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }, { srgb: false, repeat: [6, 6] });

    var mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      metalness: opts.metalness !== undefined ? opts.metalness : 0.75,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.35,
      roughnessMap: opts.flake ? flakeMap : null,
      clearcoat: 1.0,
      clearcoatRoughness: opts.ccRough !== undefined ? opts.ccRough : 0.08,
      envMapIntensity: 1.4
    });
    // Color-Korrektur: THREE.Color accepts hex number directly
    mat.color = new THREE.Color(colorHex);
    cache.set(key, mat);
    return mat;
  }

  /* ================== GLAS (dumpel getönt) ================== */
  function glassMaterial(tint) {
    var key = 'glass_' + (tint || 'std');
    if (cache.has(key)) return cache.get(key);
    var mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(tint || 0x0a0f14),
      metalness: 0.9,
      roughness: 0.08,
      envMapIntensity: 2.0,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide
    });
    cache.set(key, mat);
    return mat;
  }

  /* ================== REIFEN (Laufstreifen) ================== */
  function tireMaps() {
    if (cache.has('tire_set')) return cache.get('tire_set');
    var map = tex('tire_map', 128, 512, function (ctx, w, h) {
      var rnd = rngFactory(99);
      grain(ctx, w, h, [24, 24, 26], 8, 99);
      // umlaufende Rillen: konstant-v-Bänder → bei Lathe/Zylinder Rillen quer
      ctx.fillStyle = 'rgba(8,8,9,0.9)';
      for (var y = 0; y < h; y += 24) ctx.fillRect(0, y + 8, w, 7);
      // Flanken-Scratch + Braune-Rillen
      ctx.strokeStyle = 'rgba(60,60,64,0.5)';
      for (var i = 0; i < 40; i++) {
        ctx.lineWidth = 0.6 + rnd();
        ctx.beginPath();
        var x0 = rnd() * w;
        ctx.moveTo(x0, rnd() * h);
        ctx.lineTo(x0 + (rnd() - 0.5) * 6, rnd() * h);
        ctx.stroke();
      }
    }, { srgb: true, repeat: [1, 4] });
    var bump = tex('tire_bmp', 128, 512, function (ctx, w, h) {
      grain(ctx, w, h, [128, 128, 128], 20, 98);
      ctx.fillStyle = 'rgba(20,20,20,1)';
      for (var y = 0; y < h; y += 24) ctx.fillRect(0, y + 8, w, 7);
    }, { srgb: false, repeat: [1, 4] });
    var set = { map: map, bumpMap: bump };
    cache.set('tire_set', set);
    return set;
  }

  /* ================== FELGE (mattschwarz / gesprocht) ================== */
  function rimMaterial(spokeColor) {
    var key = 'rim_' + (spokeColor || 0);
    if (cache.has(key)) return cache.get(key);
    var mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spokeColor || 0x14151a),
      metalness: 1.0,
      roughness: 0.22,
      envMapIntensity: 1.6
    });
    cache.set(key, mat);
    return mat;
  }

  /* ================== SMOKE / FIRE / DEBRIS (Partikel-Sprites) ================== */
  function smokeSprite() {
    if (cache.has('smoke')) return cache.get('smoke');
    var t = tex('smoke', 128, 128, function (ctx, w, h) {
      var rnd = rngFactory(7);
      // weicher radialer Blob mit florigem Inneren
      var g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(200,200,205,0.85)');
      g.addColorStop(0.45, 'rgba(140,140,148,0.4)');
      g.addColorStop(1, 'rgba(90,90,96,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Florakörnung für Volumen
      for (var i = 0; i < 260; i++) {
        var a = rnd() * Math.PI * 2, r = rnd() * w * 0.42;
        blob(ctx, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r,
          rnd() * 9 + 2, rnd() * 9 + 2, 0, 'rgba(210,210,215,' + (0.03 + rnd() * 0.08) + ')', 1);
      }
    }, { srgb: true, wrap: false });
    t.premultiplyAlpha = false;
    cache.set('smoke', t);
    return t;
  }

  function fireSprite() {
    if (cache.has('fire')) return cache.get('fire');
    var t = tex('fire', 128, 128, function (ctx, w, h) {
      var rnd = rngFactory(21);
      var g = ctx.createRadialGradient(w / 2, h * 0.62, 2, w / 2, h * 0.62, w * 0.5);
      g.addColorStop(0, 'rgba(255,255,235,1)');
      g.addColorStop(0.25, 'rgba(255,214,110,0.95)');
      g.addColorStop(0.55, 'rgba(255,120,30,0.7)');
      g.addColorStop(0.8, 'rgba(190,40,10,0.3)');
      g.addColorStop(1, 'rgba(120,20,5,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Zungen nach oben
      for (var i = 0; i < 14; i++) {
        var x = w * (0.2 + rnd() * 0.6);
        blob(ctx, x, h * (0.3 + rnd() * 0.4), 4 + rnd() * 8, 14 + rnd() * 26, (rnd() - 0.5) * 0.5,
          'rgba(255,' + (150 + rnd() * 80 | 0) + ',40,' + (0.15 + rnd() * 0.3) + ')', 1);
      }
    }, { srgb: true, wrap: false });
    cache.set('fire', t);
    return t;
  }

  function sparkSprite() {
    if (cache.has('spark')) return cache.get('spark');
    var t = tex('spark', 64, 64, function (ctx, w, h) {
      var g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.3, 'rgba(255,220,140,0.9)');
      g.addColorStop(1, 'rgba(255,140,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }, { srgb: true, wrap: false });
    cache.set('spark', t);
    return t;
  }

  /* ================== SCHARFEN-DECAL (Stage-2 Dellen) ================== */
  /* transparentes decal: dunkle Dellen-Druckstellen + Kratzer bis aufs Metall */
  function dentDecal(seed) {
    var key = 'dent_' + seed;
    if (cache.has(key)) return cache.get(key);
    var t = tex(key, 256, 256, function (ctx, w, h) {
      var rnd = rngFactory(seed * 131 + 3);
      ctx.clearRect(0, 0, w, h);
      // Druckbeule: dunkler Rand, heller Kern (Beule Licht)
      var cx = w / 2 + (rnd() - 0.5) * 60, cy = h / 2 + (rnd() - 0.5) * 60;
      var g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 90);
      g.addColorStop(0, 'rgba(20,20,24,0.55)');
      g.addColorStop(0.6, 'rgba(10,10,12,0.3)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Kratzer bis aufs Blankmetall
      ctx.strokeStyle = 'rgba(190,195,205,0.85)';
      for (var i = 0; i < 8; i++) {
        ctx.lineWidth = 0.7 + rnd() * 1.6;
        ctx.beginPath();
        var x0 = cx + (rnd() - 0.5) * 120, y0 = cy + (rnd() - 0.5) * 120;
        var a = rnd() * Math.PI;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + Math.cos(a) * (20 + rnd() * 70), y0 + Math.sin(a) * (20 + rnd() * 70));
        ctx.stroke();
      }
      // Lackabsplitterung am Rand
      for (var j = 0; j < 40; j++) {
        var aa = rnd() * Math.PI * 2, rr = 60 + rnd() * 40;
        blob(ctx, cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr, 1.5 + rnd() * 3, 1 + rnd() * 2,
          rnd() * Math.PI, 'rgba(30,30,34,0.6)', 1);
      }
    }, { srgb: true, wrap: false });
    cache.set(key, t);
    return t;
  }

  /* ================== ROST / WRACK (Stage 3) ================== */
  function rustMaterial() {
    if (cache.has('rust')) return cache.get('rust');
    var map = tex('rust_map', 256, 256, function (ctx, w, h) {
      var rnd = rngFactory(555);
      grain(ctx, w, h, [74, 44, 28], 30, 555);
      for (var i = 0; i < 200; i++) {
        var v = rnd();
        var col = v < 0.4 ? [40, 26, 18] : v < 0.75 ? [122, 66, 34] : [160, 92, 44];
        blob(ctx, rnd() * w, rnd() * h, 3 + rnd() * 14, 3 + rnd() * 10, rnd() * Math.PI,
          'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0.5)', 1);
      }
      // Rost-running-Streifen
      ctx.strokeStyle = 'rgba(90,45,20,0.5)';
      for (var k = 0; k < 24; k++) {
        ctx.lineWidth = 1 + rnd() * 3;
        ctx.beginPath();
        var x = rnd() * w, y = rnd() * h;
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 8, y + 20 + rnd() * 60);
        ctx.stroke();
      }
    }, { srgb: true });
    var mat = new THREE.MeshStandardMaterial({
      map: map, metalness: 0.55, roughness: 0.85, envMapIntensity: 0.6
    });
    cache.set('rust', mat);
    return mat;
  }

  /* ================== BUNKER/BETON (Stadt-Umfeld) ================== */
  function concreteMaterial(night) {
    var key = 'concrete' + (night ? '_n' : '');
    if (cache.has(key)) return cache.get(key);
    var map = tex('concrete' + (night ? '_n' : ''), 512, 512, function (ctx, w, h) {
      var rnd = rngFactory(3131);
      grain(ctx, w, h, night ? [40, 42, 50] : [128, 126, 120], 18, 3131);
      // Betonfugen (Plattenraster)
      ctx.strokeStyle = 'rgba(30,30,32,0.6)';
      ctx.lineWidth = 3;
      for (var i = 1; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(i * w / 4, 0); ctx.lineTo(i * w / 4, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i * h / 4); ctx.lineTo(w, i * h / 4); ctx.stroke();
      }
      // Flecken + Reifenschwärze
      for (var j = 0; j < 60; j++) {
        blob(ctx, rnd() * w, rnd() * h, 6 + rnd() * 30, 5 + rnd() * 20, rnd() * Math.PI,
          'rgba(' + (rnd() < 0.5 ? '60,60,64' : '150,148,140') + ',0.25)', 1);
      }
    }, { srgb: true });
    var mat = new THREE.MeshStandardMaterial({ map: map, metalness: 0.05, roughness: 0.92 });
    cache.set(key, mat);
    return mat;
  }

  /* ================== FASSADE (Nacht, emissive Fenster) ================== */
  function facadeMaterial(seed, night) {
    var key = 'facade_' + seed + (night ? '_n' : '');
    if (cache.has(key)) return cache.get(key);
    var rnd = rngFactory(seed * 17 + 1);
    var albedo = tex('facade_alb_' + seed, 256, 512, function (ctx, w, h) {
      grain(ctx, w, h, [58, 60, 68], 12, seed * 3 + 1);
      // Panelnähte
      ctx.strokeStyle = 'rgba(20,22,26,0.8)';
      ctx.lineWidth = 2;
      for (var y = 0; y < h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      for (var x = 0; x < w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      // dunkle Glasfenster
      for (var fy = 8; fy < h - 40; fy += 64) {
        for (var fx = 8; fx < w - 40; fx += 64) {
          ctx.fillStyle = 'rgba(10,14,22,0.95)';
          ctx.fillRect(fx, fy, 44, 40);
        }
      }
    }, { srgb: true });
    var emissive = tex('facade_em_' + seed, 256, 512, function (ctx, w, h) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      var r2 = rngFactory(seed * 91 + 5);
      for (var fy = 8; fy < h - 40; fy += 64) {
        for (var fx = 8; fx < w - 40; fx += 64) {
          if (r2() < 0.55) {
            var warm = r2() < 0.7;
            ctx.fillStyle = warm ? 'rgba(255,196,110,0.95)' : 'rgba(140,220,255,0.9)';
            ctx.fillRect(fx + 2, fy + 2, 40, 36);
          }
        }
      }
    }, { srgb: true });
    var mat = new THREE.MeshStandardMaterial({
      map: albedo, emissiveMap: emissive, emissive: 0xffffff,
      emissiveIntensity: night ? 1.0 : 0.12, // Tag: Fenster fast aus, Nacht: voll glühen
      metalness: 0.2, roughness: 0.8
    });
    cache.set(key, mat);
    return mat;
  }

  /* ================== TRICHTER-Streifen (Warnkegel) ================== */
  function coneStripe() {
    if (cache.has('cone')) return cache.get('cone');
    var t = tex('cone', 64, 128, function (ctx, w, h) {
      // orang-weiß warnstreifen + Abnutzung
      ctx.fillStyle = '#e8641e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f2f0ea';
      ctx.fillRect(0, h * 0.34, w, h * 0.18);
      var rnd = rngFactory(4242);
      ctx.globalAlpha = 0.25;
      for (var i = 0; i < 40; i++) {
        blob(ctx, rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2, 0, 'rgba(60,40,30,0.5)', 1);
      }
      ctx.globalAlpha = 1;
    }, { srgb: true, wrap: false });
    cache.set('cone', t);
    return t;
  }

  /* ================== KONTAKT-SCHATTEN (radialer Blob unter Fahrzeugen) ================== */
  function contactShadowTex() {
    if (cache.has('cshadow')) return cache.get('cshadow');
    var t = tex('cshadow', 128, 128, function (ctx, w, h) {
      var g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.55)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.28)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }, { srgb: false, wrap: false });
    cache.set('cshadow', t);
    return t;
  }

  /* ================== LIVERY (Startnummern-Roundel + Streifen) ================== */
  /* Referenz-Niveau (Scandinavian Flick): Startnummern-Roundel + Flanken-Streifen als Decals */
  function liveryRoundel(num, ringColor) {
    var key = 'roundel_' + num + '_' + (ringColor || 0);
    if (cache.has(key)) return cache.get(key);
    var t = tex(key, 128, 128, function (ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2);
      ctx.fillStyle = '#f4f2ec';
      ctx.fill();
      ctx.lineWidth = w * 0.05;
      ctx.strokeStyle = ringColor || '#101014';
      ctx.stroke();
      ctx.fillStyle = '#101014';
      ctx.font = '900 ' + Math.round(w * 0.52) + 'px system-ui, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(num), w / 2, h / 2 + w * 0.02);
    }, { srgb: true, wrap: false });
    cache.set(key, t);
    return t;
  }

  function liveryStripe(color) {
    var key = 'livery_' + color;
    if (cache.has(key)) return cache.get(key);
    var t = tex(key, 64, 256, function (ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      // zwei Längsstreifen + diagonale Akzentkante (flach, skandinavisch)
      ctx.fillStyle = color;
      ctx.fillRect(w * 0.18, 0, w * 0.26, h);
      ctx.fillRect(w * 0.56, 0, w * 0.14, h);
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(w, h * 0.72);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = '#101014';
      ctx.fill();
      ctx.globalAlpha = 1;
    }, { srgb: true, wrap: false });
    cache.set(key, t);
    return t;
  }

  /* ================== GRAS/ERDBODEN ================== */
  function grassMaterial() {
    if (cache.has('grass')) return cache.get('grass');
    var map = tex('grass', 512, 512, function (ctx, w, h) {
      var rnd = rngFactory(808);
      grain(ctx, w, h, [46, 74, 38], 22, 808);
      for (var i = 0; i < 4000; i++) {
        var x = rnd() * w, y = rnd() * h;
        var g = 60 + rnd() * 70;
        ctx.strokeStyle = 'rgba(' + (30 + rnd() * 30 | 0) + ',' + g + ',' + (20 + rnd() * 24 | 0) + ',0.6)';
        ctx.lineWidth = 0.8 + rnd();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 3, y - 3 - rnd() * 5);
        ctx.stroke();
      }
      for (var j = 0; j < 80; j++) {
        blob(ctx, rnd() * w, rnd() * h, 4 + rnd() * 16, 3 + rnd() * 10, 0, 'rgba(70,58,36,0.3)', 1);
      }
    }, { srgb: true });
    var mat = new THREE.MeshStandardMaterial({ map: map, metalness: 0, roughness: 0.95 });
    cache.set('grass', mat);
    return mat;
  }

  /* ================== SKY (Himmel mit Wolken) ================== */
  function skyMaterial(night) {
    var key = 'sky' + (night ? '_n' : '');
    if (cache.has(key)) return cache.get(key);
    var t = tex(key, 512, 512, function (ctx, w, h) {
      var rnd = rngFactory(night ? 66 : 12);
      var g = ctx.createLinearGradient(0, 0, 0, h);
      if (night) {
        g.addColorStop(0, '#05070f');
        g.addColorStop(0.6, '#0c1226');
        g.addColorStop(1, '#1a2038');
      } else {
        g.addColorStop(0, '#3a6ea8');
        g.addColorStop(0.55, '#7fa8cf');
        g.addColorStop(1, '#c9d8e4');
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Wolken-Blobs
      var n = night ? 40 : 120;
      for (var i = 0; i < n; i++) {
        var a = night ? 0.05 + rnd() * 0.1 : 0.1 + rnd() * 0.25;
        blob(ctx, rnd() * w, rnd() * h * 0.7, 20 + rnd() * 70, 8 + rnd() * 22, 0,
          night ? 'rgba(120,140,190,' + a + ')' : 'rgba(255,255,255,' + a + ')', 1);
      }
      if (night) {
        // Sterne
        for (var s = 0; s < 300; s++) {
          blob(ctx, rnd() * w, rnd() * h, 0.6 + rnd(), 0.6 + rnd(), 0,
            'rgba(255,255,240,' + (0.3 + rnd() * 0.7) + ')', 1);
        }
      }
    }, { srgb: true, wrap: false });
    var mat = new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false });
    cache.set(key, mat);
    return mat;
  }

  /* Export */
  G.TEX = {
    tex: tex,
    rng: rngFactory,
    asphaltMaps: asphaltMaps,
    roadStripes: roadStripes,
    paintMaterial: paintMaterial,
    glassMaterial: glassMaterial,
    tireMaps: tireMaps,
    rimMaterial: rimMaterial,
    smokeSprite: smokeSprite,
    fireSprite: fireSprite,
    sparkSprite: sparkSprite,
    dentDecal: dentDecal,
    rustMaterial: rustMaterial,
    concreteMaterial: concreteMaterial,
    facadeMaterial: facadeMaterial,
    coneStripe: coneStripe,
    contactShadowTex: contactShadowTex,
    liveryRoundel: liveryRoundel,
    liveryStripe: liveryStripe,
    grassMaterial: grassMaterial,
    skyMaterial: skyMaterial,
    _cache: cache
  };
  if (typeof window !== 'undefined') window.TEX = G.TEX;
})(typeof window !== 'undefined' ? window : globalThis);