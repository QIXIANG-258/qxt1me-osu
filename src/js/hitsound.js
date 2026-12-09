/* Procedural multi-skin Web Audio hitsound synthesizer (zero external audio assets).
 * Generates crisp cached AudioBuffers per skin:
 *   - "yugen"   : Classic Yugen-inspired clean wooden/stone soft-click tap + airy whistle/clap/finish
 *   - "studio"  : Warm analog acoustic rimshot & muted studio percussion
 *   - "minimal" : Ultra-short high-precision metronome tick for speed/rhythm inspection
 */
(function (root) {
  "use strict";

  function QxHitsound() {
    this.ctx = null;
    this.master = null;
    this.skin = "yugen";
    this.enabled = true;
    this.volume = 0.72;
    this.muted = false;
    this.cache = {};
  }

  QxHitsound.prototype.attachContext = function (audioCtx) {
    if (!audioCtx) return;
    if (this.ctx === audioCtx) return;
    this.ctx = audioCtx;
    this.master = audioCtx.createGain();
    this._syncGain();
    this.master.connect(audioCtx.destination);
    this.cache = {};
    this._ensureSkinBuffers(this.skin);
  };

  QxHitsound.prototype._syncGain = function () {
    if (!this.master) return;
    var g = (this.enabled && !this.muted) ? Math.max(0, Math.min(1, this.volume)) * 0.62 : 0;
    this.master.gain.value = g;
  };

  QxHitsound.prototype.setSkin = function (skin) {
    if (skin === "yugen" || skin === "studio" || skin === "minimal") {
      this.skin = skin;
      if (this.ctx) this._ensureSkinBuffers(skin);
    }
  };

  QxHitsound.prototype.setEnabled = function (on) {
    this.enabled = !!on;
    this._syncGain();
  };

  QxHitsound.prototype.setVolume = function (vol, muted) {
    if (typeof vol === "number" && !isNaN(vol)) this.volume = vol;
    if (typeof muted === "boolean") this.muted = muted;
    this._syncGain();
  };

  QxHitsound.prototype._makeBuf = function (durSec, renderFn) {
    var sr = this.ctx.sampleRate;
    var len = Math.max(64, Math.floor(sr * durSec));
    var buf = this.ctx.createBuffer(2, len, sr);
    var chL = buf.getChannelData(0);
    var chR = buf.getChannelData(1);
    renderFn(chL, chR, sr, len);
    return buf;
  };

  QxHitsound.prototype._ensureSkinBuffers = function (skin) {
    if (!this.ctx || this.cache[skin]) return;
    var self = this;
    var bank = {};

    if (skin === "yugen") {
      // Yugen normal: crisp, tight matte wood/stone tap (~48ms) — clean on dense 1/4 streams
      bank.normal = self._makeBuf(0.065, function (L, R, sr, len) {
        var ph = 0, ph2 = 0;
        var lp = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          // Fast warm body pitch drop 330Hz -> 132Hz
          var f = 132 + 198 * Math.exp(-t * 95);
          ph += (2 * Math.PI * f) / sr;
          var body = Math.sin(ph) * Math.exp(-t * 62) * 0.72;
          // Clean glassy/wooden click transient (~2900Hz)
          ph2 += (2 * Math.PI * 2920) / sr;
          var click = Math.sin(ph2) * Math.exp(-t * 210) * 0.34;
          // Soft filtered noise burst (initial stick attack)
          var n = (Math.random() * 2 - 1);
          lp = lp * 0.72 + n * 0.28;
          var air = (n - lp) * Math.exp(-t * 260) * 0.28;
          var env = Math.min(1, t / 0.0014);
          var s = Math.tanh((body + click + air) * env * 1.15) * 0.78;
          L[i] = s;
          R[i] = s;
        }
      });

      // Yugen soft: lighter higher tap for slider ends, reverse arrows & inner Mania variation
      bank.soft = self._makeBuf(0.052, function (L, R, sr, len) {
        var ph = 0, ph2 = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var f = 175 + 220 * Math.exp(-t * 115);
          ph += (2 * Math.PI * f) / sr;
          ph2 += (2 * Math.PI * 3650) / sr;
          var env = Math.min(1, t / 0.0012);
          var s = (Math.sin(ph) * Math.exp(-t * 78) * 0.52 + Math.sin(ph2) * Math.exp(-t * 240) * 0.28) * env;
          L[i] = s;
          R[i] = s;
        }
      });

      // Yugen clap: crisp tight studio finger-snap / rim-clap accent
      bank.clap = self._makeBuf(0.095, function (L, R, sr, len) {
        var hp = 0, prev = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var n = Math.random() * 2 - 1;
          hp = 0.78 * (hp + n - prev);
          prev = n;
          // Subtle double micro-transient (0ms & 7ms) for natural crisp clap feel
          var e1 = Math.exp(-t * 95);
          var e2 = t > 0.007 ? Math.exp(-(t - 0.007) * 52) * 0.72 : 0;
          var s = hp * (e1 + e2) * 0.42;
          L[i] = s * 0.96;
          R[i] = s * 1.04;
        }
      });

      // Yugen whistle: delicate airy glass chime overtone
      bank.whistle = self._makeBuf(0.11, function (L, R, sr, len) {
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var env = Math.min(1, t / 0.004) * Math.exp(-t * 36);
          var s = (Math.sin(2 * Math.PI * 2480 * t) * 0.55 + Math.sin(2 * Math.PI * 3720 * t) * 0.25) * env * 0.34;
          L[i] = s;
          R[i] = s;
        }
      });

      // Yugen finish: airy soft cymbal-sheen & subtle sub-punch
      bank.finish = self._makeBuf(0.22, function (L, R, sr, len) {
        var hp = 0, prev = 0, ph = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var n = Math.random() * 2 - 1;
          hp = 0.86 * (hp + n - prev);
          prev = n;
          ph += (2 * Math.PI * (96 + 74 * Math.exp(-t * 40))) / sr;
          var sub = Math.sin(ph) * Math.exp(-t * 28) * 0.36;
          var sheen = hp * Math.exp(-t * 16) * 0.28;
          var s = (sub + sheen) * Math.min(1, t / 0.002);
          L[i] = s * 1.02;
          R[i] = s * 0.98;
        }
      });
    } else if (skin === "studio") {
      // Studio darkroom: warmer wooden rimshot acoustic console tap
      bank.normal = self._makeBuf(0.075, function (L, R, sr, len) {
        var ph = 0, ph2 = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var f = 105 + 165 * Math.exp(-t * 82);
          ph += (2 * Math.PI * f) / sr;
          ph2 += (2 * Math.PI * 1680) / sr;
          var env = Math.min(1, t / 0.0018);
          var s = (Math.sin(ph) * Math.exp(-t * 50) * 0.78 + Math.sin(ph2) * Math.exp(-t * 185) * 0.24) * env;
          s = Math.tanh(s * 1.1) * 0.74;
          L[i] = s;
          R[i] = s;
        }
      });
      bank.soft = self._makeBuf(0.06, function (L, R, sr, len) {
        var ph = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          ph += (2 * Math.PI * (145 + 140 * Math.exp(-t * 95))) / sr;
          var s = Math.sin(ph) * Math.exp(-t * 68) * Math.min(1, t / 0.0015) * 0.56;
          L[i] = s;
          R[i] = s;
        }
      });
      bank.clap = self._makeBuf(0.09, function (L, R, sr, len) {
        var hp = 0, prev = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var n = Math.random() * 2 - 1;
          hp = 0.72 * (hp + n - prev);
          prev = n;
          var s = hp * Math.exp(-t * 58) * 0.38;
          L[i] = s;
          R[i] = s;
        }
      });
      bank.whistle = self._makeBuf(0.10, function (L, R, sr, len) {
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var s = Math.sin(2 * Math.PI * 1960 * t) * Math.exp(-t * 38) * Math.min(1, t / 0.003) * 0.28;
          L[i] = s;
          R[i] = s;
        }
      });
      bank.finish = self._makeBuf(0.20, function (L, R, sr, len) {
        var hp = 0, prev = 0, ph = 0;
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var n = Math.random() * 2 - 1;
          hp = 0.82 * (hp + n - prev);
          prev = n;
          ph += (2 * Math.PI * (82 + 60 * Math.exp(-t * 36))) / sr;
          var s = (Math.sin(ph) * Math.exp(-t * 24) * 0.38 + hp * Math.exp(-t * 18) * 0.22) * Math.min(1, t / 0.002);
          L[i] = s;
          R[i] = s;
        }
      });
    } else {
      // Minimal high-contrast: ultra-tight precision metronome click (~24ms)
      bank.normal = self._makeBuf(0.036, function (L, R, sr, len) {
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var env = Math.min(1, t / 0.0008) * Math.exp(-t * 145);
          var s = (Math.sin(2 * Math.PI * 1520 * t) * 0.62 + Math.sin(2 * Math.PI * 3040 * t) * 0.32) * env * 0.72;
          L[i] = s;
          R[i] = s;
        }
      });
      bank.soft = self._makeBuf(0.028, function (L, R, sr, len) {
        for (var i = 0; i < len; i++) {
          var t = i / sr;
          var env = Math.min(1, t / 0.0008) * Math.exp(-t * 175);
          var s = Math.sin(2 * Math.PI * 2180 * t) * env * 0.45;
          L[i] = s;
          R[i] = s;
        }
      });
      bank.clap = bank.soft;
      bank.whistle = bank.soft;
      bank.finish = bank.normal;
    }

    // Taiko Don / Kat shared accents
    bank.taikoDon = self._makeBuf(0.08, function (L, R, sr, len) {
      var ph = 0;
      for (var i = 0; i < len; i++) {
        var t = i / sr;
        ph += (2 * Math.PI * (110 + 130 * Math.exp(-t * 75))) / sr;
        var s = Math.sin(ph) * Math.exp(-t * 42) * Math.min(1, t / 0.0015) * 0.75;
        L[i] = s; R[i] = s;
      }
    });
    bank.taikoKat = self._makeBuf(0.055, function (L, R, sr, len) {
      var ph = 0;
      for (var i = 0; i < len; i++) {
        var t = i / sr;
        ph += (2 * Math.PI * (640 + 480 * Math.exp(-t * 160))) / sr;
        var s = Math.sin(ph) * Math.exp(-t * 95) * Math.min(1, t / 0.001) * 0.56;
        L[i] = s; R[i] = s;
      }
    });

    this.cache[skin] = bank;
  };

  QxHitsound.prototype._playBuffer = function (buf, gainScale, playbackRate) {
    if (!this.ctx || !this.master || !buf || !this.enabled || this.muted) return;
    if (this.ctx.state === "suspended") return;
    var src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (playbackRate && playbackRate !== 1) src.playbackRate.value = playbackRate;
    var g = this.ctx.createGain();
    g.gain.value = gainScale != null ? gainScale : 1;
    src.connect(g);
    g.connect(this.master);
    src.start(this.ctx.currentTime);
  };

  QxHitsound.prototype.triggerHit = function (obj, mode, chordScale) {
    if (!this.enabled || this.muted || !this.ctx) return;
    this._ensureSkinBuffers(this.skin);
    var bank = this.cache[this.skin];
    if (!bank) return;

    var scale = chordScale || 1;
    var hs = (obj && obj.hitSound) || 0;

    if (mode === 1) {
      // Taiko
      var isKat = (hs & 2) !== 0 || (hs & 8) !== 0;
      var isBig = (hs & 4) !== 0;
      this._playBuffer(isKat ? bank.taikoKat : bank.taikoDon, (isBig ? 1.15 : 0.92) * scale, 1);
      return;
    }

    if (mode === 3) {
      // Mania: crisp key tap with very subtle pitch nuance on inner vs outer lanes
      var lane = (obj && obj.lane) || 0;
      var pitch = (lane === 1 || lane === 2) ? 1.04 : 0.98;
      this._playBuffer(bank.normal, 0.86 * scale, pitch);
      if ((hs & 8) !== 0) this._playBuffer(bank.clap, 0.72 * scale, 1);
      if ((hs & 4) !== 0) this._playBuffer(bank.finish, 0.78 * scale, 1);
      if ((hs & 2) !== 0) this._playBuffer(bank.whistle, 0.62 * scale, 1);
      return;
    }

    // Standard / Catch
    this._playBuffer(bank.normal, 0.94 * scale, 1);
    if ((hs & 8) !== 0) this._playBuffer(bank.clap, 0.85 * scale, 1);
    if ((hs & 2) !== 0) this._playBuffer(bank.whistle, 0.72 * scale, 1);
    if ((hs & 4) !== 0) this._playBuffer(bank.finish, 0.85 * scale, 1);
  };

  QxHitsound.prototype.triggerSoft = function (isReverse) {
    if (!this.enabled || this.muted || !this.ctx) return;
    this._ensureSkinBuffers(this.skin);
    var bank = this.cache[this.skin];
    if (!bank) return;
    this._playBuffer(bank.soft, isReverse ? 0.68 : 0.52, isReverse ? 1.06 : 0.96);
  };

  root.QxHitsound = QxHitsound;
})(window);
