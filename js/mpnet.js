/* CrashCity — mpnet.js
 * Multiplayer-Sync: P2P (PeerJS) full-mesh, host-authoritativ.
 * - Host hält alle Fahrzeug-/Damage-States, broadcastet Snapshots ~15 Hz.
 * - Clients senden Input (Steer/Throttle/Brake/Handbrake) + Damage-Hit-Events.
 * - Host validiert Hits (Rate-Limit + Reichweite) und rendert Schaden autoritativ.
 * Kein Server nötig außer PeerJS-Signaling (public). Credit: made by epsimc
 */
(function (G) {
  'use strict';

  var TICK_MS = 1000 / 15;      // Snapshot-Rate Host->Clients
  var INPUT_MS = 1000 / 20;     // Input-Rate Client->Host
  var HIT_RATE = 5;             // max Damage-Hits/sek pro Client
  var HIT_RANGE = 60;           // Reichweitentoleranz für Hits (Units)

  function now() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); }

  /* ---------- Host ---------- */
  function createHost(roomCode, opts) {
    opts = opts || {};
    var peer = new Peer('crashcity-' + roomCode, opts.peerOpts || {});
    var players = {};   // peerId -> {name, input, lastInput, hits:[ts], carState, lastSnap}
    var hostCar = null; // host-fahrzeug damage-state (DAMAGE.attach)
    var onSnapshot = opts.onSnapshot || function () {};
    var onJoin = opts.onJoin || function () {};
    var onLeave = opts.onLeave || function () {};
    var onHit = opts.onHit || function () {};
    var snapTimer = null, started = false;

    function sanitizeInput(i) {
      i = i || {};
      return {
        steer: clamp(+i.steer || 0, -1, 1),
        throttle: clamp(+i.throttle || 0, 0, 1),
        brake: clamp(+i.brake || 0, 0, 1),
        handbrake: !!i.handbrake,
        respawn: !!i.respawn
      };
    }

    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

    peer.on('open', function () { started = true; });
    peer.on('connection', function (conn) {
      var id = conn.peer;
      players[id] = { name: 'P' + Object.keys(players).length + 1, input: sanitizeInput(null), lastInput: now(), hits: [], conn: conn };
      onJoin(id, players[id].name);
      conn.on('data', function (msg) {
        var p = players[id];
        if (!p) return;
        if (msg && msg.t === 'input') {
          p.input = sanitizeInput(msg);
          p.lastInput = now();
        } else if (msg && msg.t === 'hit') {
          // Rate-Limit + Validierung
          var t = now();
          p.hits = p.hits.filter(function (x) { return t - x < 1000; });
          if (p.hits.length >= HIT_RATE) return; // Betrug/Lag -> verwerfen
          p.hits.push(t);
          var impact = clamp(+msg.impact || 0, 0, 100);
          var part = String(msg.part || 'body').slice(0, 12);
          if (!G.DAMAGE.PART_HP[part]) part = 'body';
          // Reichweite: nur prüfen wenn Host-Position bekannt (state._posX/_posZ wird vom Spiel gesetzt)
          if (hostCar && msg.pos && hostCar.state._posX !== undefined) {
            var dx = msg.pos.x - hostCar.state._posX, dz = msg.pos.z - hostCar.state._posZ;
            if (dx * dx + dz * dz > HIT_RANGE * HIT_RANGE) return;
          }
          onHit(id, part, impact); // Host wendet an + broadcastet Stage
        } else if (msg && msg.t === 'hello') {
          p.name = String(msg.name || p.name).slice(0, 24);
          onJoin(id, p.name);
        }
      });
      conn.on('close', function () {
        if (players[id]) { delete players[id]; onLeave(id); }
      });
    });
    peer.on('error', function (e) { if (opts.onError) opts.onError(e); });

    /* Host ruft nach Snapshot-Intervall:
     * hostSnapshot(localCars) -> sende an alle Clients.
     * localCars: [{id, pos:{x,y,z}, rot, vel, stage, hp}] */
    function broadcast(localCars) {
      var msg = { t: 'snap', ts: now(), cars: localCars || [] };
      for (var id in players) {
        try { players[id].conn.send(msg); } catch (e) { /* conn evtl. tot */ }
      }
    }

    function startSnapshotLoop(getLocalCars) {
      if (snapTimer) return;
      snapTimer = setInterval(function () {
        try { broadcast(getLocalCars ? getLocalCars() : []); } catch (e) {}
      }, TICK_MS);
    }
    function stop() {
      if (snapTimer) clearInterval(snapTimer);
      snapTimer = null;
      for (var id in players) { try { players[id].conn.close(); } catch (e) {} }
      try { peer.destroy(); } catch (e) {}
    }

    return { peer: peer, players: players, broadcast: broadcast, startSnapshotLoop: startSnapshotLoop, stop: stop };
  }

  /* ---------- Client ---------- */
  function joinRoom(roomCode, myName, opts) {
    opts = opts || {};
    var peer = new Peer(opts.peerOpts || {});
    var conn = null;
    var connected = false;
    var input = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    var remoteStates = {}; // peerId -> latest snapshot car
    var onRemote = opts.onRemote || function () {}; // (id, carState) bei neuem Snapshot
    var onStatus = opts.onStatus || function () {};
    var inputTimer = null;
    var open = false;

    peer.on('open', function () {
      open = true;
      conn = peer.connect('crashcity-' + roomCode, { reliable: false, serialization: 'json' });
      conn.on('open', function () {
        connected = true;
        onStatus('connected');
        conn.send({ t: 'hello', name: myName });
        inputTimer = setInterval(function () {
          try {
            conn.send({
              t: 'input',
              steer: input.steer, throttle: input.throttle,
              brake: input.brake, handbrake: input.handbrake
            });
          } catch (e) { onStatus('send-fail'); }
        }, INPUT_MS);
      });
      conn.on('data', function (msg) {
        if (!msg || msg.t !== 'snap') return;
        (msg.cars || []).forEach(function (c) {
          if (c.id === myName || c.isHost) return; // eigene Position nicht spiegeln
          remoteStates[c.id] = c;
          onRemote(c.id, c);
        });
      });
      conn.on('close', function () { connected = false; onStatus('disconnected'); });
      conn.on('error', function (e) { onStatus('error:' + (e && e.type)); });
    });
    peer.on('error', function (e) { onStatus('peer-error:' + (e && e.type)); if (opts.onError) opts.onError(e); });

    function setInput(i) { input = Object.assign({}, input, i || {}); }
    function sendHit(part, impact, pos) {
      if (!connected) return;
      try { conn.send({ t: 'hit', part: part, impact: impact, pos: pos }); } catch (e) {}
    }
    function stop() {
      if (inputTimer) clearInterval(inputTimer);
      inputTimer = null;
      try { peer.destroy(); } catch (e) {}
    }
    return { peer: peer, setInput: setInput, sendHit: sendHit, stop: stop, isConnected: function () { return connected; } };
  }

  G.MP = { createHost: createHost, joinRoom: joinRoom, TICK_MS: TICK_MS };
  if (typeof window !== 'undefined') window.MP = G.MP;
  if (typeof module !== 'undefined' && module.exports) module.exports = G.MP;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
