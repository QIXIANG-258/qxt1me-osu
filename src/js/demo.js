/* Original copyright-free 128 BPM procedural Web Audio demo studio ("Nocturne Pulse")
 * Renders a stereo WAV blob via OfflineAudioContext + two precision-synced demo beatmaps
 * (4K osu!mania & osu!standard) + generative darkroom vinyl cover art.
 */
(function (root) {
  "use strict";

  var BPM = 128;
  var BEAT = 60 / BPM;          // 0.46875 s
  var BEAT_MS = BEAT * 1000;    // 468.75 ms
  var OFFSET_SEC = BEAT;        // 1-beat lead-in
  var BARS = 18;                // 2-bar atmospheric intro + 6-bar verse/groove + 2-bar break + 6-bar drop + 2-bar outro
  var TOTAL_SEC = 38.0;         // includes calm outro tail for full intro/break/outro demo showcase

  var cachedAudioUrl = null;
  var cachedCoverUrl = null;
  var cachedMaps = null;

  function midiToHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  function encodeWav(buffer) {
    var numCh = buffer.numberOfChannels;
    var sr = buffer.sampleRate;
    var len = buffer.length;
    var dataBytes = len * numCh * 2;
    var out = new ArrayBuffer(44 + dataBytes);
    var dv = new DataView(out);

    function str(off, s) {
      for (var i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
    }
    str(0, "RIFF");
    dv.setUint32(4, 36 + dataBytes, true);
    str(8, "WAVE");
    str(12, "fmt ");
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, numCh, true);
    dv.setUint32(24, sr, true);
    dv.setUint32(28, sr * numCh * 2, true);
    dv.setUint16(32, numCh * 2, true);
    dv.setUint16(34, 16, true);
    str(36, "data");
    dv.setUint32(40, dataBytes, true);

    var ch0 = buffer.getChannelData(0);
    var ch1 = numCh > 1 ? buffer.getChannelData(1) : ch0;
    var pos = 44;
    for (var i = 0; i < len; i++) {
      var l = Math.max(-1, Math.min(1, ch0[i]));
      var r = Math.max(-1, Math.min(1, ch1[i]));
      dv.setInt16(pos, l < 0 ? l * 0x8000 : l * 0x7fff, true);
      pos += 2;
      dv.setInt16(pos, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      pos += 2;
    }
    return new Blob([out], { type: "audio/wav" });
  }

  function makeNoiseBuffer(ctx, durSec) {
    var len = Math.floor(ctx.sampleRate * durSec);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function synthesizeDemoAudioUrl() {
    if (cachedAudioUrl) return Promise.resolve(cachedAudioUrl);
    var OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return Promise.resolve(null);

    var sr = 44100;
    var ctx = new OfflineCtx(2, Math.floor(sr * TOTAL_SEC), sr);

    // Master bus with gentle limiter-like compressor
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;
    var master = ctx.createGain();
    master.gain.value = 0.78;
    master.connect(comp);
    comp.connect(ctx.destination);

    // Subtle stereo slap delay for synth shimmer
    var delayL = ctx.createDelay(0.6);
    var delayR = ctx.createDelay(0.6);
    delayL.delayTime.value = BEAT * 0.75;
    delayR.delayTime.value = BEAT * 0.5;
    var delayGain = ctx.createGain();
    delayGain.gain.value = 0.22;
    var delayFilter = ctx.createBiquadFilter();
    delayFilter.type = "lowpass";
    delayFilter.frequency.value = 2600;
    delayFilter.connect(delayL);
    delayFilter.connect(delayR);
    var merger = ctx.createChannelMerger(2);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(delayGain);
    delayGain.connect(master);

    var noiseBuf = makeNoiseBuffer(ctx, 0.35);

    function trigKick(t, gainAmt) {
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(148, t);
      osc.frequency.exponentialRampToValueAtTime(44, t + 0.09);
      osc.frequency.exponentialRampToValueAtTime(36, t + 0.26);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(gainAmt, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.29);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.31);
    }

    function trigSnare(t, gainAmt) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      var bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1850;
      bp.Q.value = 0.85;
      var ng = ctx.createGain();
      ng.gain.setValueAtTime(gainAmt * 0.75, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      src.connect(bp); bp.connect(ng); ng.connect(master);
      src.start(t); src.stop(t + 0.17);

      var body = ctx.createOscillator();
      var bg = ctx.createGain();
      body.type = "triangle";
      body.frequency.setValueAtTime(215, t);
      body.frequency.exponentialRampToValueAtTime(115, t + 0.07);
      bg.gain.setValueAtTime(gainAmt * 0.52, t);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      body.connect(bg); bg.connect(master);
      body.start(t); body.stop(t + 0.1);
    }

    function trigHat(t, gainAmt, open) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      var hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 7600;
      var g = ctx.createGain();
      var dec = open ? 0.13 : 0.042;
      g.gain.setValueAtTime(gainAmt, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dec);
      src.connect(hp); hp.connect(g); g.connect(master);
      src.start(t); src.stop(t + dec + 0.01);
    }

    function trigPadChord(t, midiNotes, dur, vol) {
      for (var i = 0; i < midiNotes.length; i++) {
        var osc = ctx.createOscillator();
        var flt = ctx.createBiquadFilter();
        var g = ctx.createGain();
        osc.type = i === 0 ? "triangle" : "sawtooth";
        osc.frequency.setValueAtTime(midiToHz(midiNotes[i]), t);
        osc.detune.value = (i - 1.5) * 4.5;
        flt.type = "lowpass";
        flt.frequency.setValueAtTime(950, t);
        flt.frequency.linearRampToValueAtTime(1700, t + dur * 0.45);
        flt.frequency.linearRampToValueAtTime(780, t + dur);
        g.gain.setValueAtTime(0.0008, t);
        g.gain.linearRampToValueAtTime(vol / midiNotes.length, t + 0.14);
        g.gain.setValueAtTime(vol / midiNotes.length, t + Math.max(0.18, dur - 0.25));
        g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
        osc.connect(flt); flt.connect(g); g.connect(master);
        osc.start(t); osc.stop(t + dur + 0.04);
      }
    }

    function trigPluck(t, midi, dur, vol, bright) {
      var osc1 = ctx.createOscillator();
      var osc2 = ctx.createOscillator();
      var flt = ctx.createBiquadFilter();
      var g = ctx.createGain();
      osc1.type = "sawtooth";
      osc2.type = "triangle";
      var hz = midiToHz(midi);
      osc1.frequency.setValueAtTime(hz, t);
      osc2.frequency.setValueAtTime(hz * 2, t);
      osc1.detune.value = -3;
      osc2.detune.value = 3;
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(bright ? 4200 : 2100, t);
      flt.frequency.exponentialRampToValueAtTime(480, t + dur);
      flt.Q.value = 1.4;
      g.gain.setValueAtTime(0.0008, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      osc1.connect(flt); osc2.connect(flt);
      flt.connect(g);
      g.connect(master);
      g.connect(delayFilter);
      osc1.start(t); osc2.start(t);
      osc1.stop(t + dur + 0.03); osc2.stop(t + dur + 0.03);
    }

    function trigBass(t, midi, dur, vol) {
      var osc = ctx.createOscillator();
      var flt = ctx.createBiquadFilter();
      var g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(midiToHz(midi), t);
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(520, t);
      flt.frequency.exponentialRampToValueAtTime(165, t + dur);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(flt); flt.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + dur + 0.02);
    }

    // Chord progression: Am7 -> Fmaj7 -> Cmaj7 -> G6
    var chords = [
      { root: 45, notes: [57, 60, 64, 67], arp: [69, 72, 76, 79, 76, 72, 74, 72] },
      { root: 41, notes: [53, 57, 60, 64], arp: [69, 72, 76, 81, 79, 76, 72, 74] },
      { root: 48, notes: [60, 64, 67, 71], arp: [72, 76, 79, 83, 79, 76, 74, 72] },
      { root: 43, notes: [55, 59, 62, 67], arp: [71, 74, 79, 81, 79, 74, 71, 72] }
    ];

    for (var bar = 0; bar < BARS; bar++) {
      var barT = OFFSET_SEC + bar * 4 * BEAT;
      var ch = chords[bar % 4];
      var isIntro = bar < 2;                // 0..1: ambient intro (~3.75s, no notes -> intro skip showcase)
      var isVerse = bar >= 2 && bar < 4;    // 2..3: calm verse
      var isGroove = bar >= 4 && bar < 8;   // 4..7: rhythmic groove
      var isBreak = bar >= 8 && bar < 10;   // 8..9: 2-bar mid-song breakdown (~3.75s, explicit [Events] break!)
      var isDrop = bar >= 10 && bar < 16;   // 10..15: high-energy chorus drop
      var isOutro = bar >= 16;              // 16..17: gentle fade-out outro

      // Warm atmospheric pad
      trigPadChord(barT, ch.notes, 4 * BEAT, isDrop ? 0.20 : (isBreak ? 0.19 : 0.16));

      // Drums & Bass
      for (var beat = 0; beat < 4; beat++) {
        var bt = barT + beat * BEAT;
        if (isIntro) {
          if (beat === 0) trigBass(bt, ch.root, BEAT * 2.2, 0.14);
        } else if (isVerse && (beat === 0 || beat === 2)) {
          trigKick(bt, 0.50);
          if (beat === 0) trigBass(bt, ch.root, BEAT * 1.8, 0.17);
        } else if (isGroove || isDrop) {
          trigKick(bt, isDrop ? 0.86 : 0.72);
          if (beat === 1 || beat === 3) {
            trigSnare(bt, isDrop ? 0.44 : 0.34);
          }
          trigBass(bt + BEAT * 0.5, ch.root, BEAT * 0.46, isDrop ? 0.28 : 0.20);
          if (isDrop) trigBass(bt, ch.root - 12, BEAT * 0.40, 0.22);
        } else if (isBreak) {
          // Rising pre-drop pulse on final bar of break
          if (bar === 9 && beat >= 2) {
            trigSnare(bt, 0.18 + (beat - 2) * 0.08);
            trigSnare(bt + BEAT * 0.5, 0.22 + (beat - 2) * 0.08);
          }
          if (beat === 0) trigBass(bt, ch.root, BEAT * 2.5, 0.15);
        } else if (isOutro && bar === 16 && beat === 0) {
          trigKick(bt, 0.50);
        }

        // Hi-hats
        for (var sub = 0; sub < 4; sub++) {
          var st = bt + sub * (BEAT / 4);
          if (isVerse && sub === 0) trigHat(st, 0.05, false);
          else if (isGroove && (sub === 0 || sub === 2)) trigHat(st, sub === 2 ? 0.11 : 0.06, sub === 2 && beat === 3);
          else if (isDrop) trigHat(st, sub === 2 ? 0.14 : 0.06, sub === 2 && beat === 3);
        }
      }

      // Melodic arpeggio
      var steps = isDrop ? 8 : (isGroove ? 8 : (isBreak || isIntro ? 2 : 4));
      var stepDur = (4 * BEAT) / steps;
      for (var k = 0; k < steps; k++) {
        var nt = barT + k * stepDur;
        var note = ch.arp[k % ch.arp.length];
        if (isIntro || isBreak) {
          trigPluck(nt, note, BEAT * 1.6, 0.11, false);
        } else if (isVerse) {
          trigPluck(nt, note, BEAT * 0.9, 0.14, false);
        } else if (isGroove) {
          trigPluck(nt, note, BEAT * 0.52, 0.16, false);
        } else if (isDrop) {
          trigPluck(nt, note + (k % 4 === 3 ? 12 : 0), BEAT * 0.42, 0.21, true);
        } else if (isOutro && bar === 16 && k === 0) {
          trigPluck(nt, note, BEAT * 1.8, 0.13, false);
        }
      }
    }

    // Final warm chime on bar 14 downbeat
    var endT = OFFSET_SEC + BARS * 4 * BEAT;
    trigPadChord(endT, [57, 64, 69, 72], 1.6, 0.14);

    return ctx.startRendering().then(function (rendered) {
      var blob = encodeWav(rendered);
      cachedAudioUrl = URL.createObjectURL(blob);
      return cachedAudioUrl;
    });
  }

  function buildDemoCoverUrl() {
    if (cachedCoverUrl) return cachedCoverUrl;
    var cv = document.createElement("canvas");
    cv.width = 480;
    cv.height = 480;
    var ctx = cv.getContext("2d");

    // Deep obsidian darkroom gradient
    var bg = ctx.createRadialGradient(240, 210, 20, 240, 240, 320);
    bg.addColorStop(0, "#241920");
    bg.addColorStop(0.55, "#121215");
    bg.addColorStop(1, "#0b0b0c");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 480, 480);

    // Architectural crosshair lines
    ctx.strokeStyle = "rgba(242, 241, 237, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(240, 24); ctx.lineTo(240, 456);
    ctx.moveTo(24, 240); ctx.lineTo(456, 240);
    ctx.stroke();

    // Concentric acoustic grooves
    for (var r = 46; r <= 198; r += 16) {
      ctx.beginPath();
      ctx.arc(240, 240, r, 0, Math.PI * 2);
      ctx.strokeStyle = r === 142
        ? "rgba(232, 114, 158, 0.55)"
        : "rgba(242, 241, 237, " + (r % 32 === 14 ? "0.18" : "0.08") + ")";
      ctx.lineWidth = r === 142 ? 2.4 : 1;
      ctx.stroke();
    }

    // Accent rhythm arcs
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(240, 240, 110, -Math.PI * 0.78, -Math.PI * 0.12);
    ctx.strokeStyle = "#e8729e";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(240, 240, 174, Math.PI * 0.16, Math.PI * 0.72);
    ctx.strokeStyle = "#70b8e8";
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Center acoustic pulse dot
    ctx.beginPath();
    ctx.arc(240, 240, 12, 0, Math.PI * 2);
    ctx.fillStyle = "#f2f1ed";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(240, 240, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#e8729e";
    ctx.fill();

    cachedCoverUrl = cv.toDataURL("image/png");
    return cachedCoverUrl;
  }

  function buildManiaDemoOsu() {
    var lanes = [64, 192, 320, 448];
    var objs = [];
    function tap(lane, ms, hs) {
      objs.push(lanes[lane] + ",192," + Math.round(ms) + ",1," + (hs || 0) + ",0:0:0:0:");
    }
    function hold(lane, ms, endMs, hs) {
      objs.push(lanes[lane] + ",192," + Math.round(ms) + ",128," + (hs || 0) + "," + Math.round(endMs) + ":0:0:0:0:");
    }

    var off = OFFSET_SEC * 1000;
    var breakStart = Math.round(off + 8 * 4 * BEAT_MS);
    var breakEnd = Math.round(off + 10 * 4 * BEAT_MS);

    for (var bar = 0; bar < BARS; bar++) {
      var b0 = off + bar * 4 * BEAT_MS;
      if (bar < 2 || (bar >= 8 && bar < 10) || bar >= 17) {
        // Empty atmospheric intro (bars 0-1), mid-song break (bars 8-9), and outro tail (bar 17)
        continue;
      } else if (bar < 4) {
        var p = bar % 2 === 0 ? [0, 3, 1, 2] : [3, 0, 2, 1];
        hold(p[0], b0, b0 + BEAT_MS * 1.5, bar === 2 ? 4 : 2);
        tap(p[1], b0 + BEAT_MS * 2, 0);
        tap(p[2], b0 + BEAT_MS * 2.5, 0);
        tap(p[3], b0 + BEAT_MS * 3, 8);
      } else if (bar < 8) {
        var seq = bar % 2 === 0
          ? [0, 1, 2, 3, 2, 1, 0, 2]
          : [3, 2, 1, 0, 1, 2, 3, 1];
        for (var i = 0; i < 8; i++) {
          var t = b0 + i * (BEAT_MS / 2);
          var hsG = (i === 2 || i === 6) ? 8 : (i === 0 ? 4 : 0);
          if (i === 0) hold(seq[i], t, t + BEAT_MS * 0.75, hsG);
          else tap(seq[i], t, hsG);
        }
      } else if (bar < 16) {
        var jumpPairs = [[0, 3], [1, 2], [0, 2], [1, 3]];
        for (var q = 0; q < 4; q++) {
          var qt = b0 + q * BEAT_MS;
          var pair = jumpPairs[(bar + q) % jumpPairs.length];
          if (q === 0) {
            hold(pair[0], qt, qt + BEAT_MS * 0.75, 4);
            tap(pair[1], qt, 2);
            tap((pair[1] + 1) % 4, qt + BEAT_MS * 0.5, 0);
          } else if (q === 1 || q === 3) {
            tap(pair[0], qt, 8);
            tap(pair[1], qt + BEAT_MS * 0.25, 0);
            tap(3 - pair[0], qt + BEAT_MS * 0.5, 0);
            tap(3 - pair[1], qt + BEAT_MS * 0.75, 0);
          } else {
            tap(pair[0], qt, 2);
            tap(pair[1], qt, 0);
            tap(1, qt + BEAT_MS * 0.5, 0);
            tap(2, qt + BEAT_MS * 0.75, 0);
          }
        }
      } else {
        // Bar 16 closing holds before ambient outro tail
        hold(1, b0, b0 + BEAT_MS * 2, 4);
        hold(2, b0, b0 + BEAT_MS * 2, 2);
      }
    }

    return [
      "osu file format v14",
      "// AI-GENERATED BEATMAP (OliBomby/Mapperatorinator) — STRICTLY FOR PRIVATE PERSONAL OFFLINE PLAY ONLY. DO NOT UPLOAD TO OSU! OR ANY PUBLIC PLATFORM.",
      "",
      "[General]",
      "AudioFilename: demo.wav",
      "Mode: 3",
      "PreviewTime: 18750",
      "",
      "[Metadata]",
      "Title:Nocturne Pulse (Demo)",
      "TitleUnicode:Nocturne Pulse · 声学演示",
      "Artist:QX Studio Synth",
      "ArtistUnicode:QX Studio Synth",
      "Creator:osu.qxtime.dev (AI - Private Only)",
      "Version:4K Demo",
      "Tags:AI-Generated DO-NOT-UPLOAD Private-Play-Only Demo",
      "",
      "[Difficulty]",
      "HPDrainRate:5",
      "CircleSize:4",
      "OverallDifficulty:8",
      "ApproachRate:9",
      "SliderMultiplier:1.4",
      "SliderTickRate:1",
      "",
      "[Events]",
      "2," + breakStart + "," + breakEnd,
      "",
      "[TimingPoints]",
      Math.round(off) + "," + BEAT_MS.toFixed(4) + ",4,1,0,60,1,0",
      "",
      "[HitObjects]"
    ].concat(objs).join("\n");
  }

  function buildStandardDemoOsu() {
    var objs = [];
    var off = OFFSET_SEC * 1000;

    function circle(x, y, ms, nc, hs) {
      objs.push(Math.round(x) + "," + Math.round(y) + "," + Math.round(ms) + "," + (nc ? 5 : 1) + "," + (hs || 0));
    }
    function sliderP(x0, y0, x1, y1, x2, y2, ms, slides, pxLen, nc, hs) {
      objs.push(
        Math.round(x0) + "," + Math.round(y0) + "," + Math.round(ms) + "," + (nc ? 6 : 2) + "," + (hs || 0) + "," +
        "P|" + Math.round(x1) + ":" + Math.round(y1) + "|" + Math.round(x2) + ":" + Math.round(y2) + "," +
        slides + "," + Math.round(pxLen)
      );
    }
    function spinner(ms, endMs) {
      objs.push("256,192," + Math.round(ms) + ",12,4," + Math.round(endMs));
    }

    var breakStart = Math.round(off + 8 * 4 * BEAT_MS);
    var breakEnd = Math.round(off + 10 * 4 * BEAT_MS);

    for (var bar = 0; bar < BARS; bar++) {
      var b0 = off + bar * 4 * BEAT_MS;
      if (bar < 2 || (bar >= 8 && bar < 10) || bar >= 17) {
        continue;
      } else if (bar < 4) {
        var flip = bar % 2 === 0 ? 1 : -1;
        circle(256 - 110 * flip, 128, b0, true, bar === 2 ? 4 : 2);
        circle(256, 92, b0 + BEAT_MS, false, 8);
        sliderP(
          256 + 110 * flip, 128,
          256 + 140 * flip, 210,
          256 + 40 * flip, 278,
          b0 + BEAT_MS * 2, 1, 210, false, 0
        );
      } else if (bar < 8) {
        var dir = bar % 2 === 0 ? 1 : -1;
        circle(160, 120, b0, true, 4);
        circle(352, 120, b0 + BEAT_MS * 0.5, false, 0);
        sliderP(
          256 + 96 * dir, 224,
          256, 286,
          256 - 96 * dir, 224,
          b0 + BEAT_MS * 1, 2, 145, false, 8
        );
        circle(256 - 120 * dir, 136, b0 + BEAT_MS * 3, true, 8);
        circle(256, 192, b0 + BEAT_MS * 3.5, false, 2);
      } else if (bar < 16) {
        var pts = [
          [118, 96], [394, 96], [394, 288], [118, 288],
          [256, 86], [412, 192], [256, 298], [100, 192]
        ];
        var base = (bar % 2) * 4;
        for (var i = 0; i < 4; i++) {
          var p = pts[(base + i) % pts.length];
          var hsD = i === 0 ? 4 : (i === 2 ? 8 : 0);
          circle(p[0], p[1], b0 + i * BEAT_MS * 0.5, i === 0, hsD);
        }
        var bx = bar % 2 === 0 ? 168 : 344;
        var bDir = bar % 2 === 0 ? 1 : -1;
        circle(bx, 184, b0 + BEAT_MS * 2, true, 2);
        circle(bx + 46 * bDir, 152, b0 + BEAT_MS * 2.25, false, 0);
        circle(bx + 92 * bDir, 184, b0 + BEAT_MS * 2.5, false, 0);
        sliderP(
          bx + 128 * bDir, 228,
          256, 294,
          bx - 24 * bDir, 256,
          b0 + BEAT_MS * 3, 1, 165, false, 8
        );
      } else {
        spinner(b0, b0 + BEAT_MS * 3.2);
      }
    }

    return [
      "osu file format v14",
      "// AI-GENERATED BEATMAP (OliBomby/Mapperatorinator) — STRICTLY FOR PRIVATE PERSONAL OFFLINE PLAY ONLY. DO NOT UPLOAD TO OSU! OR ANY PUBLIC PLATFORM.",
      "",
      "[General]",
      "AudioFilename: demo.wav",
      "Mode: 0",
      "PreviewTime: 18750",
      "",
      "[Metadata]",
      "Title:Nocturne Pulse (Demo)",
      "TitleUnicode:Nocturne Pulse · 声学演示",
      "Artist:QX Studio Synth",
      "ArtistUnicode:QX Studio Synth",
      "Creator:osu.qxtime.dev (AI - Private Only)",
      "Version:Standard Demo",
      "Tags:AI-Generated DO-NOT-UPLOAD Private-Play-Only Demo",
      "",
      "[Difficulty]",
      "HPDrainRate:5",
      "CircleSize:4",
      "OverallDifficulty:8",
      "ApproachRate:9",
      "SliderMultiplier:1.6",
      "SliderTickRate:1",
      "",
      "[Events]",
      "2," + breakStart + "," + breakEnd,
      "",
      "[Colours]",
      "Combo1 : 232,114,158",
      "Combo2 : 112,184,232",
      "Combo3 : 169,146,238",
      "Combo4 : 226,176,84",
      "",
      "[TimingPoints]",
      Math.round(off) + "," + BEAT_MS.toFixed(4) + ",4,1,0,60,1,0",
      "",
      "[HitObjects]"
    ].concat(objs).join("\n");
  }

  function loadDemoBundle() {
    if (!cachedMaps) {
      var maniaMap = root.QxOsu.parseBeatmap(buildManiaDemoOsu(), "Nocturne Pulse - 4K Studio [Demo].osu");
      var stdMap = root.QxOsu.parseBeatmap(buildStandardDemoOsu(), "Nocturne Pulse - Standard Studio [Demo].osu");
      maniaMap.isDemo = true;
      stdMap.isDemo = true;
      cachedMaps = [maniaMap, stdMap];
    }
    var coverUrl = buildDemoCoverUrl();
    return synthesizeDemoAudioUrl().then(function (audioUrl) {
      return {
        maps: cachedMaps,
        audioUrl: audioUrl,
        coverUrl: coverUrl
      };
    });
  }

  root.QxDemo = { loadDemoBundle: loadDemoBundle };
})(window);
