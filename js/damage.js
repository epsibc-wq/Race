/* CrashCity — damage.js
 * Damage-Loop: HP pro Teil -> Schadensstufen -> CAR.applyDamageStage
 * Stil wie textures.js/cars.js: IIFE, G-Namespace, kein ES-Modul.
 * Credit: made by epsimc
 */
(function (G) {
  'use strict';

  /* HP-Budget pro Karosserie-Teil. Summe = 100 % des Fahrzeugs.
   * keys matchen CAR.buildCar() part names (body/hood/doorL/doorR/bumperF/bumperR/glass/wheels). */
  var PART_HP = {
    body: 30,
    hood: 12,
    doorL: 10,
    doorR: 10,
    bumperF: 8,
    bumperR: 8,
    glass: 6,
    wheelFL: 4, wheelFR: 4, wheelRL: 4, wheelRR: 4
  };

  /* Stage-Schwellen auf kumuliertem Schadensanteil d (0..1).
   * Stage 0 = heil, 1 = Leistungs-/Glanzverlust, 2 = Dellen/Teile ab, 3 = Feuer/Explosion. */
  var STAGE_THRESH = [0.34, 0.67, 1.0];

  function newCarState(seedBase) {
    var hp = {};
    for (var k in PART_HP) if (Object.prototype.hasOwnProperty.call(PART_HP, k)) hp[k] = PART_HP[k];
    return {
      seedBase: seedBase || 1,
      hp: hp,
      maxHpTotal: 0,
      stage: 0,
      burning: false,
      burnT: 0,          // Sekunden bis Explosion ab Stage 3
      exploded: false,
      dead: false
    };
  }
  // PART_HP-Summe ist exakt 100 (Damage-Anteil = 1 - total/100)
  var HP_SUM = (function () { var s = 0; for (var k in PART_HP) s += PART_HP[k]; return s; })();

  function totalHp(hp) {
    var s = 0;
    for (var k in PART_HP) if (hp[k] !== undefined) s += Math.max(0, hp[k]);
    return s;
  }

  function stageForDamage(d) {
    if (d < STAGE_THRESH[0]) return 1;
    if (d < STAGE_THRESH[1]) return 2;
    return 3;
  }

  /* Impact auf ein Teil: impact >= 0 (Wucht × Winkel, von der Physik geliefert).
   * Gibt {stageChanged, newStage, part, destroyed} zurück. */
  function applyHit(state, part, impact) {
    if (!state || state.exploded) return { stageChanged: false, destroyed: false };
    impact = Math.max(0, impact || 0);
    var before = state.stage;
    if (state.hp[part] !== undefined) {
      state.hp[part] = Math.max(0, state.hp[part] - impact);
    } else {
      // unbekanntes Teil -> Schaden am body
      state.hp.body = Math.max(0, (state.hp.body || 0) - impact);
    }
    var total = 0;
    for (var k in PART_HP) total += Math.max(0, state.hp[k]);
    var d = 1 - total / HP_SUM;
    var newStage = d <= 0 ? 0 : stageForDamage(d);
    var destroyed = state.hp[part] !== undefined && state.hp[part] <= 0;
    if (newStage > before) {
      state.stage = newStage;
      // Stage 3 startet den Brenntimer
      if (newStage === 3 && !state.burning) { state.burning = true; state.burnT = 0; }
    }
    return { stageChanged: newStage > before, newStage: newStage, part: part, destroyed: destroyed };
  }

  /* Performance-Modifier aus Teil-HP (Stage 1: Motor/Achsen).
   * powerMul 1.0 -> ~0.45, gripMul 1.0 -> ~0.55 wenn alles im Keller. */
  function performanceModifiers(state) {
    if (!state) return { powerMul: 1, gripMul: 1 };
    var engineHp = Math.max(0, state.hp.body || 0) / PART_HP.body;      // 0..1
    var wheelHp = 0;
    ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'].forEach(function (w) {
      wheelHp += Math.max(0, state.hp[w] || 0);
    });
    wheelHp /= (4 * PART_HP.wheelFL);
    if (state.exploded) return { powerMul: 0, gripMul: 0 };
    var powerMul = 0.45 + 0.55 * clamp01(engineHp);
    var gripMul = 0.55 + 0.45 * clamp01(wheelHp);
    return { powerMul: powerMul, gripMul: gripMul };
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* Tick des Schadens-Timers (Stage 3: Feuer -> Explosion).
   * cb(state, event) mit event: 'burn' | 'explode' | 'wreck' */
  function tick(state, dt, cb) {
    cb = cb || function () {};
    if (!state || state.exploded) return;
    if (state.burning) {
      state.burnT += dt;
      if (state.burnT >= 4.0) { // 4 s Feuer dann Knall
        state.exploded = true;
        state.burning = false;
        cb(state, 'explode');
        return;
      }
    }
    // Teil-z destruction tracking (für Trümmer/Parts-ab)
    ['hood', 'doorL', 'doorR', 'bumperF', 'bumperR', 'glass'].forEach(function (p) {
      if (!state._detached) state._detached = {};
      if (state.hp[p] <= 0 && !state._detached[p]) {
        state._detached[p] = true;
        cb(state, 'part-off:' + p);
      }
    });
  }

  /* Bindet einen drei.js-Fahrzeug-Root (aus CAR.buildCar) an einen Damage-State.
   * Ruft CAR.applyDamageStage bei Stage-Wechsel; liefert {state, syncVisual}. */
  function attach(car3d, seedBase) {
    var state = newCarState(seedBase);
    var lastStage = -1;
    function syncVisual() {
      if (state.stage !== lastStage) {
        lastStage = state.stage;
        G.CAR.applyDamageStage(car3d, state.stage, state.seedBase);
      }
    }
    function hit(part, impact) {
      var r = applyHit(state, part, impact);
      if (r.stageChanged) syncVisual();
      return r;
    }
    return { state: state, hit: hit, syncVisual: syncVisual, tick: function (dt, cb) { tick(state, dt, cb); } };
  }

  G.DAMAGE = {
    PART_HP: PART_HP,
    newCarState: newCarState,
    applyHit: applyHit,
    performanceModifiers: performanceModifiers,
    tick: tick,
    attach: attach
  };
  if (typeof window !== 'undefined') window.DAMAGE = G.DAMAGE;
  if (typeof module !== 'undefined' && module.exports) module.exports = G.DAMAGE;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
