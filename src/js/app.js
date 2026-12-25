/* Main controller for osu.qxtime.dev — Darkroom Acoustic Studio Console */
(function () {
  "use strict";

  var ACK_KEY = "qx_osu_ai_private_ack_v1";
  var LANG_KEY = "qx_osu_lang";
  var THEME_KEY = "qx_osu_theme";
  var SKIN_KEY = "qx_osu_skin";
  var SFX_KEY = "qx_osu_sfx";
  var AUTOSKIP_KEY = "qx_osu_autoskip";
  var DEFAULT_ACCENT = [232, 114, 158];
  var DEFAULT_ACCENT_2 = [112, 184, 232];
  var SKIN_META = {
    yugen: { labelZh: "Yugen", labelEn: "Yugen", dot: "#56d4ff" },
    studio: { labelZh: "暗室", labelEn: "Studio", dot: "#e8729e" },
    minimal: { labelZh: "极简", labelEn: "Minimal", dot: "#ffd166" }
  };

  var lang = localStorage.getItem(LANG_KEY) || "zh";
  var $ = function (id) { return document.getElementById(id); };
  var toastTimer = null;

  function showToast(msg) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("is-show"); }, 2600);
  }

  function fmtTime(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  /* ── 1. Theme & Bilingual Switcher ── */
  function setTheme(theme) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", next === "light" ? "#f0eeea" : "#0f0f0f");
    drawDensityTimeline();
  }

  function applyLang() {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    var btn = $("langBtn");
    if (btn) {
      btn.setAttribute("aria-label", lang === "en" ? "切换到中文" : "Switch to English");
      var sr = btn.querySelector(".lang-sr");
      if (sr) sr.textContent = lang === "en" ? "中" : "EN";
    }
    document.querySelectorAll("[data-zh][data-en]").forEach(function (el) {
      el.textContent = el.getAttribute("data-" + lang);
    });
    document.querySelectorAll("[data-title-zh][data-title-en]").forEach(function (el) {
      el.title = el.getAttribute("data-title-" + lang);
    });
    syncPlayBtn();
    syncSkinUI();
    if (state.maps.length) renderDiffTabs();
    if (state.activeMap) renderTelemetry(state.activeMap);
  }

  /* ── 2. Action-Gated AI Compliance Modal & Topbar Policy Modal ── */
  // 允许访客先免弹窗试看内置 Demo 与声学体检面板；仅在打开本地谱面、导出或跳转 Colab 时要求确认一次。
  var gate = $("aiGate");
  var gateCheck = $("gateCheck");
  var gateConfirm = $("gateConfirm");
  var gateCloseBtn = $("gateCloseBtn");
  var pendingAckAction = null;

  function hasPrivateAck() {
    try { return localStorage.getItem(ACK_KEY) === "1"; } catch (_) { return false; }
  }
  function closeAiGate() {
    if (gate) gate.hidden = true;
    pendingAckAction = null;
  }
  function requirePrivateAck(action) {
    if (hasPrivateAck() || !gate) {
      if (typeof action === "function") action();
      return;
    }
    pendingAckAction = action;
    if (gateCheck) gateCheck.checked = false;
    if (gateConfirm) gateConfirm.disabled = true;
    gate.hidden = false;
  }
  if (gateCheck && gateConfirm) {
    gateCheck.addEventListener("change", function () {
      gateConfirm.disabled = !gateCheck.checked;
    });
    gateConfirm.addEventListener("click", function () {
      try { localStorage.setItem(ACK_KEY, "1"); } catch (_) {}
      var fn = pendingAckAction;
      pendingAckAction = null;
      gate.hidden = true;
      if (typeof fn === "function") fn();
    });
  }
  if (gateCloseBtn) gateCloseBtn.addEventListener("click", closeAiGate);
  if (gate) {
    gate.addEventListener("click", function (e) {
      if (e.target === gate) closeAiGate();
    });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && gate && !gate.hidden) closeAiGate();
  });

  var policyModal = $("policyModal");
  function setPolicyOpen(open) {
    if (!policyModal) return;
    policyModal.hidden = !open;
  }
  if ($("policyTrigger")) $("policyTrigger").addEventListener("click", function () { setPolicyOpen(true); });
  if ($("policyCloseBtn")) $("policyCloseBtn").addEventListener("click", function () { setPolicyOpen(false); });
  if ($("policyAckBtn")) $("policyAckBtn").addEventListener("click", function () { setPolicyOpen(false); });
  if (policyModal) {
    policyModal.addEventListener("click", function (e) {
      if (e.target === policyModal) setPolicyOpen(false);
    });
  }

  /* ── 3. Dynamic Cover Accent Extraction ── */
  var currentAccent = DEFAULT_ACCENT.slice();
  var currentAccent2 = DEFAULT_ACCENT_2.slice();

  function applyAccent(rgb1, rgb2, ambientAlpha) {
    currentAccent = rgb1 ? rgb1.slice() : DEFAULT_ACCENT.slice();
    currentAccent2 = rgb2 ? rgb2.slice() : DEFAULT_ACCENT_2.slice();
    var rootStyle = document.documentElement.style;
    rootStyle.setProperty("--accent-rgb", currentAccent.join(", "));
    rootStyle.setProperty("--accent-2-rgb", currentAccent2.join(", "));
    rootStyle.setProperty("--ambient-opacity", String(ambientAlpha != null ? ambientAlpha : 0.85));
    if (player) {
      player.setAccent(currentAccent, currentAccent2);
      requestRenderOnce();
    }
    drawDensityTimeline();
  }

  function extractCoverAccent(url) {
    if (!url) {
      applyAccent(DEFAULT_ACCENT, DEFAULT_ACCENT_2, 0.48);
      return;
    }
    var img = new Image();
    img.onload = function () {
      try {
        var cv = document.createElement("canvas");
        cv.width = 24;
        cv.height = 24;
        var ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        var data = ctx.getImageData(0, 0, 24, 24).data;
        var bestScore = -1;
        var best = null;
        for (var i = 0; i < data.length; i += 4) {
          var r = data[i], g = data[i + 1], b = data[i + 2];
          var max = Math.max(r, g, b), min = Math.min(r, g, b);
          var lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          var sat = max > 0 ? (max - min) / max : 0;
          if (lum < 0.16 || lum > 0.88 || sat < 0.22) continue;
          var score = sat * (1 - Math.abs(lum - 0.56));
          if (score > bestScore) {
            bestScore = score;
            best = [r, g, b];
          }
        }
        if (best) {
          // Gently normalize luminance so extracted accent reads cleanly in darkroom
          var maxC = Math.max(best[0], best[1], best[2], 1);
          var lift = maxC < 190 ? (212 / maxC) : 1;
          var c1 = [
            Math.min(242, Math.round(best[0] * lift)),
            Math.min(242, Math.round(best[1] * lift)),
            Math.min(242, Math.round(best[2] * lift))
          ];
          // Complementary cool companion tint
          var c2 = [
            Math.round(c1[2] * 0.65 + 72),
            Math.round(c1[0] * 0.45 + 110),
            Math.round(c1[1] * 0.55 + 128)
          ];
          applyAccent(c1, c2, 0.92);
          return;
        }
      } catch (_) {}
      applyAccent(DEFAULT_ACCENT, DEFAULT_ACCENT_2, 0.72);
    };
    img.onerror = function () {
      applyAccent(DEFAULT_ACCENT, DEFAULT_ACCENT_2, 0.48);
    };
    img.src = url;
  }

  /* ── 4. Web Audio Real-Time Analyser Pipeline ── */
  var audioEl = new Audio();
  audioEl.preload = "auto";
  audioEl.volume = 0.72;

  var audioCtx = null;
  var analyser = null;
  var freqBins = null;
  var smoothBass = 0;
  var smoothSpec = new Float32Array(32);
  var hitsound = window.QxHitsound ? new window.QxHitsound() : null;

  function ensureAudioAnalyser() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(function () {});
      }
      if (hitsound) hitsound.attachContext(audioCtx);
      return;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      audioCtx = new AudioCtx();
      var src = audioCtx.createMediaElementSource(audioEl);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);
      analyser.connect(audioCtx.destination);
      freqBins = new Uint8Array(analyser.frequencyBinCount);
      if (hitsound) hitsound.attachContext(audioCtx);
    } catch (_) {
      audioCtx = null;
      analyser = null;
    }
  }

  function sampleAudioEnergy() {
    if (!analyser || !freqBins || !state.playing || !state.audioUrl) {
      smoothBass *= 0.86;
      for (var z = 0; z < smoothSpec.length; z++) smoothSpec[z] *= 0.84;
      return { bass: smoothBass, spectrum: smoothSpec };
    }
    analyser.getByteFrequencyData(freqBins);
    var bassSum = 0;
    for (var b = 0; b < 6; b++) bassSum += freqBins[b];
    var rawBass = Math.min(1, (bassSum / (6 * 255)) * 1.35);
    smoothBass = smoothBass * 0.62 + rawBass * 0.38;

    var count = smoothSpec.length;
    var step = Math.max(1, Math.floor((freqBins.length * 0.78) / count));
    for (var i = 0; i < count; i++) {
      var val = (freqBins[Math.min(freqBins.length - 1, i * step)] || 0) / 255;
      smoothSpec[i] = smoothSpec[i] * 0.55 + val * 0.45;
    }
    return { bass: smoothBass, spectrum: smoothSpec };
  }

  /* ── 5. Studio Player State & Skin Controller ── */
  var stageCanvas = $("stageCanvas");
  var densityCanvas = $("densityCanvas");
  var player = stageCanvas ? new window.QxPlayer(stageCanvas) : null;
  var activeSkin = localStorage.getItem(SKIN_KEY) || "yugen";
  if (!SKIN_META[activeSkin]) activeSkin = "yugen";
  if (player) player.setSkin(activeSkin);
  if (hitsound) {
    hitsound.setSkin(activeSkin);
    var savedSfx = localStorage.getItem(SFX_KEY);
    hitsound.setEnabled(savedSfx !== "0");
    hitsound.setVolume(audioEl.volume, false);
  }

  var skinBtn = $("skinBtn");
  var skinPopover = $("skinPopover");

  function setSkinPopoverOpen(open) {
    if (!skinPopover || !skinBtn) return;
    skinPopover.hidden = !open;
    skinBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function syncSkinUI() {
    var meta = SKIN_META[activeSkin] || SKIN_META.yugen;
    var lbl = $("skinLabel");
    var dot = $("skinDot");
    var sfxDot = document.querySelector("#sfxBtn .sfx-dot");
    var autoDot = document.querySelector("#autoSkipBtn .autoskip-dot");
    if (lbl) lbl.textContent = lang === "en" ? meta.labelEn : meta.labelZh;
    if (dot) {
      dot.style.background = meta.dot;
      dot.style.boxShadow = "0 0 6px " + meta.dot + "aa";
    }
    if (sfxDot) sfxDot.style.setProperty("--sfx-dot-col", meta.dot);
    if (autoDot) autoDot.style.setProperty("--sfx-dot-col", meta.dot);
    if (skinPopover) {
      skinPopover.querySelectorAll(".skin-opt[data-skin]").forEach(function (el) {
        var on = el.getAttribute("data-skin") === activeSkin;
        el.classList.toggle("is-active", on);
        el.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
  }

  function applySkin(nextSkin, notify) {
    if (!SKIN_META[nextSkin]) return;
    activeSkin = nextSkin;
    try { localStorage.setItem(SKIN_KEY, activeSkin); } catch (_) {}
    if (player) player.setSkin(activeSkin);
    if (hitsound) hitsound.setSkin(activeSkin);
    syncSkinUI();
    drawDensityTimeline();
    requestRenderOnce();
    if (notify) {
      var m = SKIN_META[activeSkin];
      showToast(lang === "en" ? ("Skin & SFX: " + m.labelEn) : ("已切换皮肤与音效：" + m.labelZh));
    }
  }

  var state = {
    sourceKind: null,      // 'osz' | 'osu' | 'demo'
    sourceName: "",
    zipEntries: null,
    maps: [],
    activeMap: null,
    activeIdx: 0,
    audioUrl: null,
    audioIsDemo: false,
    bgUrl: null,
    bgIsDemo: false,
    playing: false,
    playbackRate: 1,
    virtualTimeMs: 0,
    lastFrameTs: 0,
    muted: false,
    lastVol: 0.72,
    hoverFrac: -1,
    hitEvents: [],
    nextHitEventIdx: 0,
    prevTickMs: 0,
    autoSkip: localStorage.getItem(AUTOSKIP_KEY) === "1",
    activeBreak: null,
    lastAutoSkipKey: ""
  };

  /* Precompute sorted hitsound event timeline (hit heads + slider reverse/tails) */
  function buildHitEvents(map) {
    if (!map || !map.hitObjects || !map.hitObjects.length) return [];
    var evs = [];
    var objs = map.hitObjects;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.kind === "spinner") continue;
      evs.push({ time: o.time, kind: "hit", obj: o });
      if (o.kind === "slider" && o.slideDuration > 40) {
        for (var s = 1; s <= o.slides; s++) {
          evs.push({
            time: o.time + o.slideDuration * s,
            kind: s < o.slides ? "reverse" : "tail",
            obj: o
          });
        }
      }
    }
    evs.sort(function (a, b) { return a.time - b.time; });
    return evs;
  }

  function syncHitCursor(ms) {
    var evs = state.hitEvents;
    var lo = 0, hi = evs.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (evs[mid].time < ms - 12) lo = mid + 1;
      else hi = mid;
    }
    state.nextHitEventIdx = lo;
    state.prevTickMs = ms;
  }

  function fireDueHitsounds(nowMs) {
    if (!hitsound || !hitsound.enabled || !state.playing || !state.activeMap) return;
    var evs = state.hitEvents;
    if (!evs.length) return;
    var dt = nowMs - state.prevTickMs;
    // If jumped backwards or stalled > 180ms (e.g. background tab), silently resync without bursting
    if (dt < 0 || dt > 180) {
      syncHitCursor(nowMs);
      return;
    }
    state.prevTickMs = nowMs;

    var firedHits = [];
    var firedSoft = [];
    while (state.nextHitEventIdx < evs.length && evs[state.nextHitEventIdx].time <= nowMs) {
      var ev = evs[state.nextHitEventIdx++];
      if (ev.time >= nowMs - 140) {
        if (ev.kind === "hit") firedHits.push(ev);
        else firedSoft.push(ev);
      }
    }
    if (firedHits.length) {
      var mode = state.activeMap.mode;
      var chordScale = firedHits.length > 1 ? (1 / Math.sqrt(firedHits.length)) : 1;
      // Cap simultaneous triggers per frame so dense chords sound crisp without clipping
      var limit = Math.min(firedHits.length, 3);
      for (var k = 0; k < limit; k++) {
        hitsound.triggerHit(firedHits[k].obj, mode, chordScale);
      }
    }
    if (firedSoft.length) {
      hitsound.triggerSoft(firedSoft[0].kind === "reverse");
    }
  }

  function revokeUrls() {
    if (state.audioUrl && !state.audioIsDemo) {
      URL.revokeObjectURL(state.audioUrl);
    }
    if (state.bgUrl && !state.bgIsDemo) {
      URL.revokeObjectURL(state.bgUrl);
    }
    state.audioUrl = null;
    state.audioIsDemo = false;
    state.bgUrl = null;
    state.bgIsDemo = false;
  }

  function currentTimeMs() {
    if (state.audioUrl && !isNaN(audioEl.currentTime)) return audioEl.currentTime * 1000;
    return state.virtualTimeMs;
  }

  function totalDurationMs() {
    var mapDur = state.activeMap ? state.activeMap.durationMs : 1000;
    if (state.audioUrl && !isNaN(audioEl.duration) && audioEl.duration > 0) {
      return Math.max(mapDur, audioEl.duration * 1000);
    }
    return mapDur;
  }

  function seekToMs(ms, keepAutoKey) {
    var clamped = Math.max(0, Math.min(totalDurationMs(), ms));
    state.virtualTimeMs = clamped;
    if (!keepAutoKey) state.lastAutoSkipKey = "";
    if (state.audioUrl) {
      try { audioEl.currentTime = clamped / 1000; } catch (_) {}
    }
    syncHitCursor(clamped);
    requestRenderOnce();
  }

  function setPlaying(on) {
    if (!state.activeMap) return;
    state.playing = !!on;
    if (state.playing) {
      ensureAudioAnalyser();
      syncHitCursor(currentTimeMs());
    }
    if (state.audioUrl) {
      if (state.playing) {
        audioEl.play().catch(function () {
          state.playing = false;
          syncPlayBtn();
          syncLoop();
        });
      } else {
        audioEl.pause();
      }
    }
    syncPlayBtn();
    syncLoop();
    requestRenderOnce();
  }

  function syncPlayBtn() {
    var btn = $("playBtn");
    var lbl = $("playLbl");
    if (!btn) return;
    btn.disabled = !state.activeMap;
    btn.classList.toggle("is-playing", state.playing);
    if (lbl) {
      lbl.textContent = state.playing
        ? (lang === "en" ? "Pause" : "暂停")
        : (lang === "en" ? "Play" : "播放预览");
    }
  }

  function updateCoverSlot(url) {
    var img = $("coverImg");
    var fb = $("coverFallback");
    if (!img || !fb) return;
    if (url) {
      img.src = url;
      img.hidden = false;
      fb.hidden = true;
    } else {
      img.removeAttribute("src");
      img.hidden = true;
      fb.hidden = false;
    }
  }

  /* ── 6. Acoustic Density Waveform Timeline ── */
  function drawDensityTimeline() {
    if (!densityCanvas || !densityCanvas.getContext) return;
    var rect = densityCanvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.max(300, Math.round(rect.width || 720));
    var H = Math.max(48, Math.round(rect.height || 62));
    if (densityCanvas.width !== W * dpr || densityCanvas.height !== H * dpr) {
      densityCanvas.width = W * dpr;
      densityCanvas.height = H * dpr;
    }
    var ctx = densityCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Subtle acoustic horizontal grid lines
    ctx.strokeStyle = "rgba(242, 241, 237, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(H * 0.32) + 0.5); ctx.lineTo(W, Math.round(H * 0.32) + 0.5);
    ctx.moveTo(0, Math.round(H * 0.66) + 0.5); ctx.lineTo(W, Math.round(H * 0.66) + 0.5);
    ctx.stroke();

    var map = state.activeMap;
    if (!map || !map.density || !map.density.length) return;

    // Highlight intro / mid-song break / outro empty bands subtly on the density timeline
    var totalMs = Math.max(1, totalDurationMs());
    var segs = map.breaks ? map.breaks.slice() : [];
    if (map.lastEnd > 0 && totalMs - map.lastEnd >= 2500 && !segs.some(function (s) { return s.kind === "outro"; })) {
      segs.push({ kind: "outro", start: map.lastEnd + 500, end: totalMs });
    }
    for (var s = 0; s < segs.length; s++) {
      var sg = segs[s];
      var sx = Math.max(0, (sg.start / totalMs) * W);
      var ex = Math.min(W, (sg.end / totalMs) * W);
      var sw = Math.max(0, ex - sx);
      if (sw < 2) continue;
      ctx.fillStyle = sg.kind === "break"
        ? "rgba(86, 212, 255, 0.085)"
        : "rgba(242, 241, 237, 0.055)";
      ctx.fillRect(sx, 0, sw, H);
      // Subtle top hairline marking the empty segment span
      ctx.fillStyle = sg.kind === "break"
        ? "rgba(86, 212, 255, 0.42)"
        : "rgba(242, 241, 237, 0.22)";
      ctx.fillRect(sx, 0, sw, 2);
    }

    var bins = map.density;
    var maxV = Math.max(0.5, map.peakNps || 1);
    var prog = Math.max(0, Math.min(1, currentTimeMs() / totalMs));
    var bw = W / bins.length;
    var ac = currentAccent;

    for (var i = 0; i < bins.length; i++) {
      var frac = bins[i] / maxV;
      var bh = Math.max(2, frac * (H - 14));
      var x = i * bw;
      var passed = (i / bins.length) <= prog;
      if (frac > 0.72) {
        ctx.fillStyle = passed
          ? "rgba(" + ac[0] + "," + ac[1] + "," + ac[2] + ", 0.94)"
          : "rgba(" + ac[0] + "," + ac[1] + "," + ac[2] + ", 0.42)";
      } else {
        ctx.fillStyle = passed
          ? "rgba(242, 241, 237, 0.78)"
          : "rgba(242, 241, 237, 0.22)";
      }
      ctx.fillRect(x + 0.5, H - bh - 3, Math.max(1.4, bw - 1.2), bh);
    }

    // Hover hairline preview
    if (state.hoverFrac >= 0 && state.hoverFrac <= 1) {
      var hx = state.hoverFrac * W;
      ctx.fillStyle = "rgba(242, 241, 237, 0.38)";
      ctx.fillRect(hx, 0, 1, H);
    }

    // Playhead cursor
    var px = prog * W;
    ctx.fillStyle = "#f2f1ed";
    ctx.fillRect(px - 0.75, 0, 1.5, H);
    ctx.fillStyle = "rgb(" + ac[0] + "," + ac[1] + "," + ac[2] + ")";
    ctx.fillRect(px - 2.5, 0, 5, 3);
  }

  /* ── 7. Acoustic Telemetry Inspector ── */
  function renderTelemetry(map) {
    var zh = lang !== "en";
    $("metaTitle").textContent = map.title;
    $("metaArtist").textContent = map.artist + " · [" + map.version + "]";
    $("metaCreator").textContent = (zh ? "制谱：" : "Mapper: ") + map.creator;

    var chip = $("modeChip");
    if (chip) {
      chip.textContent = map.mode === 3 ? ("osu!mania " + map.keyCount + "K") : map.modeName;
      chip.hidden = false;
    }

    var bpmStr = map.minBpm > 0
      ? (Math.abs(map.maxBpm - map.minBpm) < 0.8
          ? Math.round(map.minBpm) + " BPM"
          : Math.round(map.minBpm) + "–" + Math.round(map.maxBpm) + " BPM")
      : "—";
    $("mBpm").textContent = bpmStr + (map.uninheritedCount > 1 ? " (" + map.uninheritedCount + ")" : "");

    var objText = map.mode === 3
      ? map.hitObjects.length + " (" + map.counts.circle + "R / " + map.counts.hold + "LN)"
      : map.hitObjects.length + " (" + map.counts.circle + "C / " + map.counts.slider + "S)";
    $("mObjects").textContent = objText;
    $("mNps").textContent = map.avgNps.toFixed(1) + " / " + map.peakNps.toFixed(1) + " NPS";
    $("mStats").textContent = (map.mode === 3 ? (map.keyCount + "K") : ("CS" + map.cs)) +
      " · AR" + map.ar + " · OD" + map.od + " · HP" + map.hp;

    // Spike ratio gauge + diagnostic copy
    var ratio = map.spikeRatio || 1;
    var spikeVal = $("spikeVal");
    var needle = $("spikeNeedle");
    if (spikeVal) spikeVal.textContent = ratio.toFixed(2) + "×";
    if (needle) {
      var pct = Math.max(3, Math.min(97, ((ratio - 1.0) / 2.0) * 100));
      needle.style.left = pct.toFixed(1) + "%";
      needle.classList.add("is-visible");
    }

    var diag = $("diagBox");
    if (diag) {
      var msg;
      if (ratio >= 2.2) {
        msg = zh
          ? "<strong>检测到明显前后难度分化</strong>（峰值达均值 " + ratio.toFixed(1) + "×）。波形高亮处为高密高潮，重制时可降低 temperature 至 0.75–0.80 或加 expression/simple。"
          : "<strong>Noticeable difficulty spike</strong> (peak " + ratio.toFixed(1) + "× avg NPS). Highlighted regions mark dense drops; try lowering temperature to 0.75–0.80.";
      } else if (ratio >= 1.65) {
        msg = zh
          ? "<strong>难度起伏自然有张力</strong>（峰值约均值 " + ratio.toFixed(1) + "×），副歌段偏紧凑，点击波形高亮处可直接试听校验。"
          : "<strong>Natural dynamic contrast</strong> (peak " + ratio.toFixed(1) + "× avg NPS). Click waveform highlights to inspect choruses.";
      } else {
        msg = zh
          ? "<strong>全曲密度分布平稳</strong>（峰值仅均值 " + ratio.toFixed(1) + "×），前后衔接顺滑，适合稳定练习。"
          : "<strong>Very even density pacing</strong> (peak " + ratio.toFixed(1) + "× avg NPS), ideal for consistent play.";
      }
      diag.innerHTML = msg;
    }

    // Distribution section: Mania lanes OR Standard/Taiko/Catch composition
    var distTitle = $("distTitle");
    var distNote = $("distNote");
    var laneBars = $("laneBars");
    var compBars = $("compBars");

    if (map.mode === 3 && map.laneCounts && map.laneCounts.length) {
      if (distTitle) distTitle.textContent = zh ? "MANIA 各轨键数分布" : "MANIA LANE BALANCE";
      var maxL = Math.max.apply(null, map.laneCounts) || 1;
      var half = Math.floor(map.laneCounts.length / 2);
      var leftSum = 0, rightSum = 0;
      for (var i = 0; i < map.laneCounts.length; i++) {
        if (i < half) leftSum += map.laneCounts[i];
        else if (i >= map.laneCounts.length - half) rightSum += map.laneCounts[i];
      }
      var totLR = Math.max(1, leftSum + rightSum);
      var symPct = Math.round((1 - Math.abs(leftSum - rightSum) / totLR) * 100);
      if (distNote) distNote.textContent = (zh ? "左右对称 " : "Symmetry ") + symPct + "%";

      laneBars.hidden = false;
      compBars.hidden = true;
      laneBars.innerHTML = map.laneCounts.map(function (c, idx) {
        var pct = Math.max(10, Math.round((c / maxL) * 100));
        var isPeak = c === maxL;
        return '<div class="lane-col' + (isPeak ? ' is-accent' : '') + '">' +
          '<div class="lane-fill" style="height:' + pct + '%" title="K' + (idx + 1) + ': ' + c + '"></div>' +
          '<span class="lane-lbl">K' + (idx + 1) + '·' + c + '</span>' +
          '</div>';
      }).join("");
    } else {
      if (distTitle) distTitle.textContent = zh ? "物件类型构成" : "OBJECT COMPOSITION";
      var total = Math.max(1, map.hitObjects.length);
      var pC = (map.counts.circle / total) * 100;
      var pS = (map.counts.slider / total) * 100;
      var pSp = (map.counts.spinner / total) * 100;
      if (distNote) distNote.textContent = total + (zh ? " 物件" : " objs");

      laneBars.hidden = true;
      compBars.hidden = false;
      compBars.innerHTML =
        '<div class="comp-track">' +
          (pC > 0 ? '<div class="comp-seg c-circle" style="width:' + pC.toFixed(1) + '%"></div>' : '') +
          (pS > 0 ? '<div class="comp-seg c-slider" style="width:' + pS.toFixed(1) + '%"></div>' : '') +
          (pSp > 0 ? '<div class="comp-seg c-spinner" style="width:' + Math.max(2, pSp).toFixed(1) + '%"></div>' : '') +
        '</div>' +
        '<div class="comp-legend">' +
          '<span><i class="comp-swatch" style="background:rgba(var(--accent-rgb),.85)"></i>' + (zh ? '圆圈 ' : 'Circles ') + map.counts.circle + ' (' + Math.round(pC) + '%)</span>' +
          '<span><i class="comp-swatch" style="background:rgba(var(--accent-2-rgb),.85)"></i>' + (zh ? '滑条 ' : 'Sliders ') + map.counts.slider + ' (' + Math.round(pS) + '%)</span>' +
          (map.counts.spinner > 0 ? '<span><i class="comp-swatch" style="background:rgba(var(--warn-rgb),.85)"></i>' + (zh ? '转盘 ' : 'Spinners ') + map.counts.spinner + '</span>' : '') +
        '</div>';
    }

    var scrollCtl = $("scrollCtl");
    if (scrollCtl) scrollCtl.hidden = map.mode !== 3;

    // AI Stamp badge
    var badge = $("stampBadge");
    var dot = $("stampDot");
    if (badge && dot) {
      if (map.hasAiStamp) {
        dot.className = "stamp-dot is-ok";
        badge.textContent = zh ? "已含 AI·私用标识" : "AI-Only Stamped";
      } else {
        dot.className = "stamp-dot is-warn";
        badge.textContent = zh ? "未检测到 AI 标识" : "Missing AI Stamp";
      }
    }
    var exportBtn = $("stampExportBtn");
    if (exportBtn) exportBtn.disabled = false;
  }

  /* ── 8. Difficulty Selection, Multi-Diff Dock, Demo Loading & File Decoding ── */
  var diffDock = $("diffDock");
  var diffViewport = $("diffViewport");
  var diffPrevBtn = $("diffPrevBtn");
  var diffNextBtn = $("diffNextBtn");
  var diffAllBtn = $("diffAllBtn");
  var diffPopover = $("diffPopover");

  function setDiffPopoverOpen(open) {
    if (!diffPopover || !diffAllBtn) return;
    diffPopover.hidden = !open;
    diffAllBtn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      var activeOpt = diffPopover.querySelector(".diff-opt.is-active");
      if (activeOpt) activeOpt.scrollIntoView({ block: "nearest" });
    }
  }

  function updateDockArrows() {
    if (!diffViewport || !diffPrevBtn || !diffNextBtn) return;
    var maxScroll = Math.max(0, diffViewport.scrollWidth - diffViewport.clientWidth);
    diffPrevBtn.disabled = diffViewport.scrollLeft <= 2;
    diffNextBtn.disabled = maxScroll <= 2 || diffViewport.scrollLeft >= maxScroll - 2;
  }

  function scrollActiveDiffIntoView() {
    if (!diffViewport || !diffDock || diffDock.hidden) return;
    var active = diffViewport.querySelector(".diff-pill.is-active");
    if (active) {
      active.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    }
    setTimeout(updateDockArrows, 180);
  }

  function shortModeBadge(m) {
    if (m.mode === 3) return m.keyCount + "K";
    if (m.mode === 1) return "Taiko";
    if (m.mode === 2) return "Catch";
    return "STD";
  }

  function shouldUseDock(maps) {
    if (!maps || maps.length <= 1) return false;
    if (maps.length >= 3) return true;
    var totalChars = maps.reduce(function (acc, m) { return acc + (m.version || "").length; }, 0);
    return totalChars > 30;
  }

  function renderDiffTabs() {
    var inlineEl = $("diffPills");
    var dockEl = $("diffDockPills");
    var countLbl = $("diffCountLabel");
    if (!inlineEl || !dockEl) return;

    var useDock = shouldUseDock(state.maps);
    inlineEl.innerHTML = "";
    dockEl.innerHTML = "";
    if (diffPopover) diffPopover.innerHTML = "";

    if (diffDock) diffDock.hidden = !useDock;
    inlineEl.hidden = useDock;
    setDiffPopoverOpen(false);

    if (countLbl) {
      countLbl.textContent = lang === "en"
        ? ("All (" + state.maps.length + ")")
        : ("全部 (" + state.maps.length + ")");
    }

    var targetEl = useDock ? dockEl : inlineEl;
    state.maps.forEach(function (m, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.role = "tab";
      b.className = "diff-pill" + (i === state.activeIdx ? " is-active" : "");
      b.title = m.version + " · " + m.avgNps.toFixed(1) + " NPS (" + m.hitObjects.length + " objs)";

      var nameSpan = document.createElement("span");
      nameSpan.textContent = m.version;
      b.appendChild(nameSpan);

      if (useDock && m.avgNps > 0) {
        var npsSpan = document.createElement("span");
        npsSpan.className = "diff-nps";
        npsSpan.textContent = m.avgNps.toFixed(1);
        b.appendChild(npsSpan);
      }

      b.addEventListener("click", function () { selectDifficulty(i, state.playing); });
      targetEl.appendChild(b);

      // Populate full dropdown popover rows
      if (useDock && diffPopover) {
        var opt = document.createElement("button");
        opt.type = "button";
        opt.role = "option";
        opt.className = "diff-opt" + (i === state.activeIdx ? " is-active" : "");
        opt.setAttribute("aria-selected", i === state.activeIdx ? "true" : "false");

        var main = document.createElement("span");
        main.className = "diff-opt-main";
        var idxSpan = document.createElement("span");
        idxSpan.className = "diff-opt-idx";
        idxSpan.textContent = (i + 1 < 10 ? "0" : "") + (i + 1);
        var nm = document.createElement("span");
        nm.className = "diff-opt-name";
        nm.textContent = m.version;
        main.appendChild(idxSpan);
        main.appendChild(nm);

        var meta = document.createElement("span");
        meta.className = "diff-opt-meta";
        var modeSp = document.createElement("span");
        modeSp.className = "diff-opt-mode";
        modeSp.textContent = shortModeBadge(m);
        var statSp = document.createElement("span");
        statSp.textContent = m.avgNps.toFixed(1) + " NPS · " + m.hitObjects.length;
        meta.appendChild(modeSp);
        meta.appendChild(statSp);

        opt.appendChild(main);
        opt.appendChild(meta);
        opt.addEventListener("click", function () {
          setDiffPopoverOpen(false);
          selectDifficulty(i, state.playing);
        });
        diffPopover.appendChild(opt);
      }
    });

    requestAnimationFrame(function () {
      updateDockArrows();
      scrollActiveDiffIntoView();
    });
  }

  function selectDifficulty(idx, autoPlay) {
    var map = state.maps[idx];
    if (!map) return;
    setPlaying(false);
    state.activeMap = map;
    state.activeIdx = idx;
    state.virtualTimeMs = 0;
    state.hitEvents = buildHitEvents(map);
    state.activeBreak = null;
    state.lastAutoSkipKey = "";
    syncHitCursor(0);

    if (state.sourceKind === "demo") {
      audioEl.src = state.audioUrl || "";
      audioEl.currentTime = 0;
      audioEl.playbackRate = state.playbackRate || 1;
    } else {
      revokeUrls();
      if (state.zipEntries) {
        var audioTarget = (map.audioFilename || "").toLowerCase();
        var audioEntry = state.zipEntries.find(function (e) { return audioTarget && e.name.toLowerCase().endsWith(audioTarget); })
          || state.zipEntries.find(function (e) { return /\.(mp3|ogg|wav)$/i.test(e.name); });
        if (audioEntry) {
          var mime = audioEntry.name.toLowerCase().endsWith(".ogg") ? "audio/ogg"
            : (audioEntry.name.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg");
          state.audioUrl = URL.createObjectURL(new Blob([audioEntry.data], { type: mime }));
          audioEl.src = state.audioUrl;
          audioEl.playbackRate = state.playbackRate || 1;
        }
        if (map.bgFilename) {
          var bgTarget = map.bgFilename.toLowerCase();
          var bgEntry = state.zipEntries.find(function (e) { return e.name.toLowerCase().endsWith(bgTarget); });
          if (bgEntry) {
            state.bgUrl = URL.createObjectURL(new Blob([bgEntry.data]));
          }
        }
      }
    }

    if (player) player.setBeatmap(map, state.bgUrl);
    updateCoverSlot(state.bgUrl);
    extractCoverAccent(state.bgUrl);

    $("dropOverlay").classList.add("is-loaded");
    if ($("stagePanel")) $("stagePanel").classList.add("is-loaded");
    if (timelineBox) timelineBox.classList.add("is-loaded");

    document.querySelectorAll(".diff-pill").forEach(function (el, i) {
      el.classList.toggle("is-active", i === idx);
    });
    if (diffPopover) {
      diffPopover.querySelectorAll(".diff-opt").forEach(function (el, i) {
        el.classList.toggle("is-active", i === idx);
        el.setAttribute("aria-selected", i === idx ? "true" : "false");
      });
    }
    scrollActiveDiffIntoView();

    renderTelemetry(map);
    syncPlayBtn();
    drawDensityTimeline();
    syncLoop();
    requestRenderOnce();

    if (autoPlay) {
      setPlaying(true);
    }
  }

  function launchDemo(diffIndex) {
    if (!window.QxDemo) return;
    // If already in demo and no explicit index passed, toggle between 4K Mania & Standard
    if (state.sourceKind === "demo" && diffIndex === undefined) {
      var nextIdx = (state.activeIdx + 1) % state.maps.length;
      selectDifficulty(nextIdx, true);
      showToast(lang === "en" ? ("Switched demo: " + state.maps[nextIdx].version) : ("已切换演示：" + state.maps[nextIdx].version));
      return;
    }

    var targetIdx = diffIndex || 0;
    window.QxDemo.loadDemoBundle().then(function (bundle) {
      setPlaying(false);
      revokeUrls();
      state.sourceKind = "demo";
      state.sourceName = "Nocturne Pulse [Demo].osu";
      state.zipEntries = null;
      state.maps = bundle.maps;
      state.audioUrl = bundle.audioUrl;
      state.audioIsDemo = true;
      state.bgUrl = bundle.coverUrl;
      state.bgIsDemo = true;
      state.activeIdx = targetIdx;
      renderDiffTabs();
      selectDifficulty(targetIdx, true);
      showToast(lang === "en" ? "Playing built-in 128 BPM synth demo" : "正在播放内置 128 BPM 声学合成演示");
    }).catch(function (err) {
      showToast((lang === "en" ? "Demo init failed: " : "演示初始化失败：") + (err && err.message ? err.message : err));
    });
  }

  async function loadLocalFile(file) {
    if (!file) return;
    var lower = file.name.toLowerCase();
    try {
      setPlaying(false);
      if (lower.endsWith(".osz") || lower.endsWith(".zip")) {
        var buf = await file.arrayBuffer();
        var entries = await window.QxZip.parseZip(buf);
        var osuEntries = entries.filter(function (e) { return e.name.toLowerCase().endsWith(".osu"); });
        if (!osuEntries.length) {
          showToast(lang === "en" ? "No .osu beatmap found inside this .osz" : "该 .osz 压缩包里未找到 .osu 谱面文件");
          return;
        }
        var dec = new TextDecoder("utf-8", { fatal: false });
        var parsed = osuEntries.map(function (e) {
          return window.QxOsu.parseBeatmap(dec.decode(e.data), e.name);
        });
        // Sort beatmaps naturally from easiest -> hardest (grouped by mode, then avgNps -> peakNps -> object count)
        parsed.sort(function (a, b) {
          if (a.mode !== b.mode) return a.mode - b.mode;
          if (Math.abs(a.avgNps - b.avgNps) > 0.08) return a.avgNps - b.avgNps;
          if (Math.abs(a.peakNps - b.peakNps) > 0.1) return a.peakNps - b.peakNps;
          return a.hitObjects.length - b.hitObjects.length;
        });
        revokeUrls();
        state.sourceKind = "osz";
        state.sourceName = file.name;
        state.zipEntries = entries;
        state.maps = parsed;
        state.activeIdx = 0;
      } else if (lower.endsWith(".osu")) {
        var txt = await file.text();
        revokeUrls();
        state.sourceKind = "osu";
        state.sourceName = file.name;
        state.zipEntries = null;
        state.maps = [window.QxOsu.parseBeatmap(txt, file.name)];
        state.activeIdx = 0;
      } else if (/\.(mp3|ogg|wav)$/i.test(lower) && state.activeMap) {
        if (state.audioUrl && !state.audioIsDemo) URL.revokeObjectURL(state.audioUrl);
        state.audioUrl = URL.createObjectURL(file);
        state.audioIsDemo = false;
        audioEl.src = state.audioUrl;
        showToast(lang === "en" ? "Attached local audio track" : "已挂接本地伴奏，点击播放即可同步预览");
        return;
      } else {
        showToast(lang === "en" ? "Please drop a .osz or .osu file" : "请拖入 .osz 或 .osu 谱面文件");
        return;
      }

      renderDiffTabs();
      selectDifficulty(0, false);
      showToast(lang === "en" ? ("Loaded " + file.name + " (offline)") : ("已本地解析：" + file.name));
    } catch (err) {
      showToast((lang === "en" ? "Failed to parse file: " : "解析失败：") + (err && err.message ? err.message : err));
    }
  }

  /* ── 9. One-Click AI Compliance Stamp & Export ── */
  function exportStamped() {
    if (!state.activeMap) return;
    var enc = new TextEncoder();
    var dec = new TextDecoder("utf-8", { fatal: false });
    var blob, outName;

    if (state.sourceKind === "osz" && state.zipEntries) {
      var updated = state.zipEntries.map(function (e) {
        if (e.name.toLowerCase().endsWith(".osu")) {
          var stamped = window.QxOsu.stampOsuText(dec.decode(e.data));
          return { name: e.name, data: enc.encode(stamped) };
        }
        return e;
      });
      var zipBytes = window.QxZip.buildZip(updated);
      blob = new Blob([zipBytes], { type: "application/octet-stream" });
      outName = /\[AI/i.test(state.sourceName)
        ? state.sourceName
        : state.sourceName.replace(/\.osz$/i, "") + " [AI - Private Only].osz";
    } else {
      var stampedTxt = window.QxOsu.stampOsuText(state.activeMap.rawText);
      blob = new Blob([stampedTxt], { type: "text/plain;charset=utf-8" });
      var base = state.activeMap.filename || state.sourceName || "beatmap.osu";
      outName = /\[AI/i.test(base)
        ? base
        : base.replace(/\.osu$/i, "") + " [AI - Private Only].osu";
    }

    var a = document.createElement("a");
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    showToast(lang === "en" ? "Exported with [AI - Private Only] & DO-NOT-UPLOAD tags" : "已写入 AI 防上传标识并导出到本地");
  }

  /* ── 10. Wire Controls, Theater Mode, Preset Copy & Shortcuts ── */
  var stageWrap = $("stageWrap");
  var fileInput = $("fileInput");
  var timelineBox = $("timelineBox");
  var timelineTip = $("timelineTip");

  if ($("openFileBtn")) $("openFileBtn").addEventListener("click", function () {
    requirePrivateAck(function () { fileInput.click(); });
  });
  if ($("heroPickBtn")) $("heroPickBtn").addEventListener("click", function () {
    requirePrivateAck(function () { fileInput.click(); });
  });
  if ($("heroDemoMania")) $("heroDemoMania").addEventListener("click", function () { launchDemo(0); });
  if ($("heroDemoStd")) $("heroDemoStd").addEventListener("click", function () { launchDemo(1); });
  if ($("demoSwitchBtn")) $("demoSwitchBtn").addEventListener("click", function () { launchDemo(undefined); });
  if ($("colabOpenBtn")) {
    $("colabOpenBtn").addEventListener("click", function (e) {
      if (hasPrivateAck()) return;
      e.preventDefault();
      var href = $("colabOpenBtn").href;
      requirePrivateAck(function () { window.open(href, "_blank", "noopener"); });
    });
  }

  if (fileInput) {
    fileInput.addEventListener("change", function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      loadLocalFile(f).finally(function () { fileInput.value = ""; });
    });
  }

  if (stageWrap) {
    ["dragenter", "dragover"].forEach(function (ev) {
      stageWrap.addEventListener(ev, function (e) { e.preventDefault(); stageWrap.classList.add("is-dragover"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      stageWrap.addEventListener(ev, function (e) { e.preventDefault(); stageWrap.classList.remove("is-dragover"); });
    });
    stageWrap.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        var dropped = e.dataTransfer.files[0];
        requirePrivateAck(function () { loadLocalFile(dropped); });
      }
    });
  }

  if ($("playBtn")) $("playBtn").addEventListener("click", function () { setPlaying(!state.playing); });
  if ($("stampExportBtn")) $("stampExportBtn").addEventListener("click", function () {
    requirePrivateAck(exportStamped);
  });

  if ($("themeBtn")) {
    $("themeBtn").addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme") || "dark";
      setTheme(cur === "dark" ? "light" : "dark");
    });
  }

  if ($("langBtn")) {
    $("langBtn").addEventListener("click", function () {
      lang = lang === "zh" ? "en" : "zh";
      try { localStorage.setItem(LANG_KEY, lang); } catch (_) {}
      applyLang();
    });
  }

  // Theater wide mode
  function toggleTheater(force) {
    var next = force !== undefined ? !!force : !document.body.classList.contains("is-theater");
    document.body.classList.toggle("is-theater", next);
    var tb = $("theaterBtn");
    if (tb) tb.setAttribute("aria-pressed", next ? "true" : "false");
    requestAnimationFrame(function () {
      if (player) { player.resize(); requestRenderOnce(); }
      drawDensityTimeline();
      updateDockArrows();
    });
  }
  if ($("theaterBtn")) $("theaterBtn").addEventListener("click", function () { toggleTheater(); });

  // Volume, Mute & Hitsound SFX Toggle
  var volRange = $("volRange");
  var volGroup = volRange ? volRange.closest(".vol-group") : null;
  var sfxBtn = $("sfxBtn");
  function syncSfxBtn() {
    if (!sfxBtn || !hitsound) return;
    sfxBtn.classList.toggle("is-on", hitsound.enabled);
    sfxBtn.setAttribute("aria-pressed", hitsound.enabled ? "true" : "false");
  }
  syncSfxBtn();
  if (sfxBtn && hitsound) {
    sfxBtn.addEventListener("click", function () {
      var next = !hitsound.enabled;
      hitsound.setEnabled(next);
      try { localStorage.setItem(SFX_KEY, next ? "1" : "0"); } catch (_) {}
      syncSfxBtn();
      showToast(lang === "en"
        ? (next ? "Skin hitsounds ON" : "Skin hitsounds OFF")
        : (next ? "已开启皮肤打击音效" : "已关闭皮肤打击音效"));
    });
  }

  function setMuted(mute) {
    state.muted = !!mute;
    audioEl.muted = state.muted;
    if (hitsound) hitsound.setVolume(audioEl.volume, state.muted);
    if (volGroup) volGroup.classList.toggle("is-muted", state.muted || audioEl.volume === 0);
  }
  if ($("muteBtn")) {
    $("muteBtn").addEventListener("click", function () {
      if (state.muted) {
        if (audioEl.volume === 0) {
          audioEl.volume = state.lastVol || 0.72;
          if (volRange) volRange.value = String(audioEl.volume);
        }
        setMuted(false);
      } else {
        state.lastVol = audioEl.volume || 0.72;
        setMuted(true);
      }
    });
  }
  if (volRange) {
    volRange.addEventListener("input", function (e) {
      var v = parseFloat(e.target.value) || 0;
      audioEl.volume = v;
      if (v > 0) state.lastVol = v;
      if (hitsound) hitsound.setVolume(v, v === 0);
      setMuted(v === 0);
    });
  }

  var rateGroup = $("rateGroup");
  if (rateGroup) {
    rateGroup.addEventListener("click", function (e) {
      var btn = e.target.closest(".seg-btn[data-rate]");
      if (!btn) return;
      var r = parseFloat(btn.getAttribute("data-rate")) || 1;
      state.playbackRate = r;
      audioEl.playbackRate = r;
      rateGroup.querySelectorAll(".seg-btn").forEach(function (el) {
        el.classList.toggle("is-active", el === btn);
      });
    });
  }
  if ($("scrollRange")) {
    $("scrollRange").addEventListener("input", function (e) {
      var v = parseInt(e.target.value, 10) || 22;
      if (player) player.scrollSpeed = v;
      $("scrollVal").textContent = String(v);
      requestRenderOnce();
    });
  }

  audioEl.addEventListener("ended", function () {
    state.playing = false;
    syncPlayBtn();
    syncLoop();
    requestRenderOnce();
  });

  // Preset copy buttons
  document.querySelectorAll(".copy-btn[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var text = btn.getAttribute("data-copy") || "";
      var done = function () {
        showToast(lang === "en" ? "Copied preset parameters" : "已复制调优预设参数");
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
      function fallbackCopy() {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (_) {}
        ta.remove();
        done();
      }
    });
  });

  // Timeline click, drag & hover inspection
  var scrubbing = false;
  function fracFromEvent(e) {
    var r = timelineBox.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
  }
  function updateHoverTip(frac) {
    if (!timelineTip || !state.activeMap) return;
    if (frac < 0 || frac > 1) {
      timelineTip.hidden = true;
      return;
    }
    var ms = frac * totalDurationMs();
    var bins = state.activeMap.density || [];
    var idx = Math.min(bins.length - 1, Math.max(0, Math.floor(frac * bins.length)));
    var nps = bins[idx] || 0;
    timelineTip.textContent = fmtTime(ms) + " · " + nps.toFixed(1) + " NPS";
    timelineTip.style.left = Math.max(8, Math.min(92, frac * 100)).toFixed(1) + "%";
    timelineTip.hidden = false;
  }

  if (timelineBox) {
    timelineBox.addEventListener("pointerdown", function (e) {
      if (!state.activeMap) return;
      scrubbing = true;
      timelineBox.setPointerCapture(e.pointerId);
      var f = fracFromEvent(e);
      state.hoverFrac = f;
      seekToMs(f * totalDurationMs());
      updateHoverTip(f);
      drawDensityTimeline();
    });
    timelineBox.addEventListener("pointermove", function (e) {
      if (!state.activeMap) return;
      var f = fracFromEvent(e);
      state.hoverFrac = f;
      updateHoverTip(f);
      if (scrubbing) seekToMs(f * totalDurationMs());
      drawDensityTimeline();
    });
    timelineBox.addEventListener("pointerup", function () { scrubbing = false; });
    timelineBox.addEventListener("pointerleave", function () {
      if (!scrubbing) {
        state.hoverFrac = -1;
        updateHoverTip(-1);
        drawDensityTimeline();
      }
    });
  }

  // Skin switcher popover
  if (skinBtn) {
    skinBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      setDiffPopoverOpen(false);
      setSkinPopoverOpen(skinPopover && skinPopover.hidden);
    });
  }
  if (skinPopover) {
    skinPopover.addEventListener("click", function (e) {
      var opt = e.target.closest(".skin-opt[data-skin]");
      if (!opt) return;
      applySkin(opt.getAttribute("data-skin"), true);
      setSkinPopoverOpen(false);
    });
  }

  // Multi-difficulty dock scrolling, mouse wheel, arrow buttons & all-difficulty popover
  if (diffPrevBtn && diffViewport) {
    diffPrevBtn.addEventListener("click", function () {
      diffViewport.scrollBy({ left: -Math.max(180, diffViewport.clientWidth * 0.65), behavior: "smooth" });
    });
  }
  if (diffNextBtn && diffViewport) {
    diffNextBtn.addEventListener("click", function () {
      diffViewport.scrollBy({ left: Math.max(180, diffViewport.clientWidth * 0.65), behavior: "smooth" });
    });
  }
  if (diffViewport) {
    diffViewport.addEventListener("scroll", updateDockArrows, { passive: true });
    diffViewport.addEventListener("wheel", function (e) {
      if (diffViewport.scrollWidth <= diffViewport.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        diffViewport.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }
  if (diffAllBtn) {
    diffAllBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      setSkinPopoverOpen(false);
      setDiffPopoverOpen(diffPopover && diffPopover.hidden);
    });
  }
  document.addEventListener("click", function (e) {
    if (diffPopover && !diffPopover.hidden && !e.target.closest(".diff-menu-wrap")) {
      setDiffPopoverOpen(false);
    }
    if (skinPopover && !skinPopover.hidden && !e.target.closest(".skin-menu-wrap")) {
      setSkinPopoverOpen(false);
    }
  });

  // Auto-Skip empty sections toggle & floating Stage Skip pill
  var skipPill = $("skipPill");
  var skipPillText = $("skipPillText");
  var autoSkipBtn = $("autoSkipBtn");

  function syncAutoSkipBtn() {
    if (!autoSkipBtn) return;
    autoSkipBtn.classList.toggle("is-on", state.autoSkip);
    autoSkipBtn.setAttribute("aria-pressed", state.autoSkip ? "true" : "false");
  }
  syncAutoSkipBtn();
  if (autoSkipBtn) {
    autoSkipBtn.addEventListener("click", function () {
      state.autoSkip = !state.autoSkip;
      state.lastAutoSkipKey = "";
      try { localStorage.setItem(AUTOSKIP_KEY, state.autoSkip ? "1" : "0"); } catch (_) {}
      syncAutoSkipBtn();
      showToast(lang === "en"
        ? (state.autoSkip ? "Auto-skip intros & breaks ON" : "Auto-skip OFF (manual SKIP pill active)")
        : (state.autoSkip ? "已开启自动跳过前奏与休息段" : "已关闭自动跳过（保留手动跳过按钮）"));
    });
  }

  function findActiveEmptySegment(nowMs) {
    var map = state.activeMap;
    if (!map) return null;
    var total = totalDurationMs();
    var breaks = map.breaks || [];
    for (var i = 0; i < breaks.length; i++) {
      var b = breaks[i];
      if (b.kind === "intro" && nowMs < b.skipTo - 350) {
        return b;
      }
      if (b.kind === "break" && nowMs >= b.start && nowMs < b.skipTo - 350) {
        return b;
      }
      if (b.kind === "outro" && nowMs >= b.start && total - nowMs >= 1000) {
        return b;
      }
    }
    // Dynamic outro check if real audio file lasts longer than map.durationMs
    if (map.lastEnd > 0 && nowMs >= map.lastEnd + 800 && total - nowMs >= 1500) {
      return { kind: "outro", start: map.lastEnd + 500, end: total, skipTo: 0 };
    }
    return null;
  }

  function performSkipSegment(seg, isAuto) {
    if (!seg || !state.activeMap) return;
    var zh = lang !== "en";
    if (seg.kind === "outro") {
      var replayTarget = (state.activeMap.firstTime >= 2200) ? Math.max(0, state.activeMap.firstTime - 950) : 0;
      seekToMs(replayTarget);
      if (!state.playing) setPlaying(true);
      showToast(zh ? "已从首音符重播谱面" : "Replaying from first note");
      return;
    }
    seekToMs(seg.skipTo, !!isAuto);
    drawDensityTimeline();
    if (isAuto) {
      showToast(seg.kind === "intro"
        ? (zh ? "已自动跳过前奏" : "Auto-skipped intro")
        : (zh ? "已自动跳过中场休息段" : "Auto-skipped break"));
    }
  }

  function updateSkipState(nowMs) {
    if (!skipPill || !state.activeMap) {
      if (skipPill) skipPill.hidden = true;
      state.activeBreak = null;
      return;
    }
    var seg = findActiveEmptySegment(nowMs);
    state.activeBreak = seg;
    if (!seg) {
      skipPill.hidden = true;
      return;
    }

    // Auto-skip intro & mid-song break when enabled during active playback
    if (state.autoSkip && state.playing && (seg.kind === "intro" || seg.kind === "break")) {
      var key = seg.kind + ":" + Math.round(seg.start);
      if (state.lastAutoSkipKey !== key && seg.skipTo > nowMs + 450) {
        state.lastAutoSkipKey = key;
        performSkipSegment(seg, true);
        skipPill.hidden = true;
        return;
      }
    }

    var zh = lang !== "en";
    var remSec = Math.max(0, (seg.end - nowMs) / 1000).toFixed(1);
    if (skipPillText) {
      if (seg.kind === "intro") {
        skipPillText.textContent = zh ? ("跳过前奏 · " + remSec + "s") : ("Skip Intro · " + remSec + "s");
      } else if (seg.kind === "break") {
        skipPillText.textContent = zh ? ("跳过休息段 · " + remSec + "s") : ("Skip Break · " + remSec + "s");
      } else {
        skipPillText.textContent = zh ? "重播谱面" : "Replay";
      }
    }
    skipPill.hidden = false;
  }

  if (skipPill) {
    skipPill.addEventListener("click", function () {
      if (state.activeBreak) performSkipSegment(state.activeBreak, false);
    });
  }

  // Global keyboard shortcuts
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (skinPopover && !skinPopover.hidden) { setSkinPopoverOpen(false); return; }
      if (diffPopover && !diffPopover.hidden) { setDiffPopoverOpen(false); return; }
      if (policyModal && !policyModal.hidden) { setPolicyOpen(false); return; }
      if (document.body.classList.contains("is-theater")) { toggleTheater(false); return; }
    }
    if (gate && !gate.hidden) return;
    if (policyModal && !policyModal.hidden) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) return;

    if (e.code === "Space" && state.activeMap) {
      e.preventDefault();
      setPlaying(!state.playing);
    } else if (e.code === "ArrowLeft" && state.activeMap) {
      e.preventDefault();
      seekToMs(currentTimeMs() - 5000);
      drawDensityTimeline();
    } else if (e.code === "ArrowRight" && state.activeMap) {
      e.preventDefault();
      seekToMs(currentTimeMs() + 5000);
      drawDensityTimeline();
    } else if ((e.key === "t" || e.key === "T") && window.innerWidth > 1040) {
      toggleTheater();
    } else if (e.key === "m" || e.key === "M") {
      if ($("muteBtn")) $("muteBtn").click();
    } else if (e.key === "h" || e.key === "H") {
      if (sfxBtn) sfxBtn.click();
    } else if ((e.key === "s" || e.key === "S") && state.activeBreak) {
      e.preventDefault();
      performSkipSegment(state.activeBreak, false);
    }
  });

  window.addEventListener("resize", function () {
    if (player) player.resize();
    drawDensityTimeline();
    updateDockArrows();
    requestRenderOnce();
  });

  /* ── 11. On-Demand 60fps Master Render Loop ── */
  var rafId;
  var onceQueued;

  function renderFrame() {
    var now = currentTimeMs();
    updateSkipState(now);
    var energy = state.playing ? sampleAudioEnergy() : 0;
    if (player) player.render(now, energy);

    if (state.activeMap) {
      var total = totalDurationMs();
      $("timeReadout").textContent = fmtTime(now) + " / " + fmtTime(total);
      if (timelineBox) {
        timelineBox.setAttribute("aria-valuenow", String(Math.round((now / Math.max(1, total)) * 100)));
      }
      drawDensityTimeline();
    }
  }

  function requestRenderOnce() {
    if (rafId || onceQueued) return;
    onceQueued = true;
    requestAnimationFrame(function () {
      onceQueued = false;
      if (!rafId) renderFrame();
    });
  }

  function syncLoop() {
    var needLoop = !!(state.playing && state.activeMap && !document.hidden);
    if (needLoop && !rafId) {
      state.lastFrameTs = 0;
      rafId = requestAnimationFrame(tick);
    } else if (!needLoop && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function tick(ts) {
    rafId = 0;
    if (!state.playing || !state.activeMap || document.hidden) return;
    if (!state.lastFrameTs) state.lastFrameTs = ts;
    var dt = Math.min(60, ts - state.lastFrameTs);
    state.lastFrameTs = ts;

    if (!state.audioUrl) {
      var rate = state.playbackRate || 1;
      state.virtualTimeMs += dt * rate;
      if (state.virtualTimeMs >= totalDurationMs()) {
        state.virtualTimeMs = 0;
        state.playing = false;
        syncPlayBtn();
      }
    }

    fireDueHitsounds(currentTimeMs());
    renderFrame();

    if (state.playing && state.activeMap && !document.hidden) {
      rafId = requestAnimationFrame(tick);
    }
  }

  if (player) player.onBgLoad = requestRenderOnce;
  document.addEventListener("visibilitychange", syncLoop);

  applyLang();
  syncPlayBtn();
  requestRenderOnce();

  (function reportVisit() {
    if (location.hostname !== "osu.qxtime.dev") return;
    var k = "qx_v_osu_" + new Date(Date.now() + 288e5).toISOString().slice(0, 10);
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); } catch (_) {}
    fetch("https://universe.qxtime.dev/api/visits?site=osu", {
      method: "POST", mode: "cors", keepalive: true
    }).catch(function () { try { sessionStorage.removeItem(k); } catch (_) {} });
  })();
})();
