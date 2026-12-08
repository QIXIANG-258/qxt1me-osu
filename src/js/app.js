/* Main controller for osu.qxtime.dev — 100% client-side .osz/.osu studio & AI compliance gate. */
(function () {
  "use strict";

  var ACK_KEY = "qx_osu_ai_private_ack_v1";
  var LANG_KEY = "qx_osu_lang";
  var lang = localStorage.getItem(LANG_KEY) || "zh";

  var $ = function (id) { return document.getElementById(id); };
  var toastTimer = null;

  function showToast(msg) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("is-show"); }, 2800);
  }

  function fmtTime(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  /* ── 1. Bilingual Switcher ── */
  function applyLang() {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    var btn = $("langBtn");
    if (btn) btn.textContent = lang === "en" ? "中文" : "EN";
    document.querySelectorAll("[data-zh][data-en]").forEach(function (el) {
      el.textContent = el.getAttribute("data-" + lang);
    });
    if (state.activeMap) renderTelemetry(state.activeMap);
  }

  /* ── 2. Mandatory First-Visit AI Non-Upload Gate ── */
  var gate = $("aiGate");
  var gateCheck = $("gateCheck");
  var gateConfirm = $("gateConfirm");
  if (gate && !localStorage.getItem(ACK_KEY)) {
    gate.hidden = false;
  }
  if (gateCheck && gateConfirm) {
    gateCheck.addEventListener("change", function () {
      gateConfirm.disabled = !gateCheck.checked;
    });
    gateConfirm.addEventListener("click", function () {
      localStorage.setItem(ACK_KEY, "1");
      gate.hidden = true;
    });
  }

  /* ── 3. Ambient Starfield Background ── */
  (function initStars() {
    var cv = $("bgStars");
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext("2d");
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var W = 0, H = 0, stars = [];
    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = [];
      var count = Math.min(110, Math.max(48, Math.round((W * H) / 14500)));
      for (var i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: 0.5 + Math.random() * 1.25,
          a: 0.18 + Math.random() * 0.55,
          ph: Math.random() * Math.PI * 2,
          sp: 0.007 + Math.random() * 0.015
        });
      }
    }
    function draw() {
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.ph += s.sp;
        var a = s.a * (0.55 + 0.45 * Math.sin(s.ph));
        ctx.fillStyle = "rgba(232,238,255," + a.toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!reduced) requestAnimationFrame(draw);
    }
    resize();
    window.addEventListener("resize", resize);
    draw();
  })();

  /* ── 4. Local .osz / .osu Studio Player State ── */
  var stageCanvas = $("stageCanvas");
  var densityCanvas = $("densityCanvas");
  var player = stageCanvas ? new window.QxPlayer(stageCanvas) : null;
  var audioEl = new Audio();
  audioEl.preload = "auto";
  audioEl.volume = 0.72;

  var state = {
    sourceKind: null,      // 'osz' | 'osu'
    sourceName: "",
    zipEntries: null,      // Array<{ name, data }>
    maps: [],              // parsed beatmaps
    activeMap: null,
    audioUrl: null,
    bgUrl: null,
    playing: false,
    virtualTimeMs: 0,
    lastFrameTs: 0
  };

  function revokeUrls() {
    if (state.audioUrl) { URL.revokeObjectURL(state.audioUrl); state.audioUrl = null; }
    if (state.bgUrl) { URL.revokeObjectURL(state.bgUrl); state.bgUrl = null; }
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

  function seekToMs(ms) {
    var clamped = Math.max(0, Math.min(totalDurationMs(), ms));
    state.virtualTimeMs = clamped;
    if (state.audioUrl) {
      try { audioEl.currentTime = clamped / 1000; } catch (_) {}
    }
  }

  function setPlaying(on) {
    if (!state.activeMap) return;
    state.playing = !!on;
    if (state.audioUrl) {
      if (state.playing) {
        audioEl.play().catch(function () { state.playing = false; syncPlayBtn(); });
      } else {
        audioEl.pause();
      }
    }
    syncPlayBtn();
  }

  function syncPlayBtn() {
    var btn = $("playBtn");
    if (!btn) return;
    btn.disabled = !state.activeMap;
    btn.textContent = state.playing
      ? (lang === "en" ? "⏸ Pause" : "⏸ 暂停")
      : (lang === "en" ? "▶ Play" : "▶ 播放预览");
  }

  function drawDensityTimeline() {
    if (!densityCanvas || !densityCanvas.getContext) return;
    var rect = densityCanvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.max(300, Math.round(rect.width || 720));
    var H = Math.max(48, Math.round(rect.height || 64));
    if (densityCanvas.width !== W * dpr || densityCanvas.height !== H * dpr) {
      densityCanvas.width = W * dpr;
      densityCanvas.height = H * dpr;
    }
    var ctx = densityCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var map = state.activeMap;
    if (!map || !map.density || !map.density.length) return;

    var bins = map.density;
    var maxV = Math.max(0.5, map.peakNps || 1);
    var prog = Math.max(0, Math.min(1, currentTimeMs() / Math.max(1, totalDurationMs())));
    var bw = W / bins.length;

    for (var i = 0; i < bins.length; i++) {
      var frac = bins[i] / maxV;
      var bh = Math.max(2, frac * (H - 18));
      var x = i * bw;
      var passed = (i / bins.length) <= prog;
      // Highlight high-strain spikes (> 75% of peak) in warm rose-gold
      if (frac > 0.75) {
        ctx.fillStyle = passed ? "rgba(255, 102, 170, 0.95)" : "rgba(251, 191, 36, 0.52)";
      } else {
        ctx.fillStyle = passed ? "rgba(56, 189, 248, 0.90)" : "rgba(148, 163, 184, 0.32)";
      }
      ctx.fillRect(x + 0.5, H - bh - 4, Math.max(1.5, bw - 1), bh);
    }

    // Playhead cursor line
    var px = prog * W;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(px - 1, 0, 2, H);
  }

  function renderTelemetry(map) {
    var zh = lang !== "en";
    $("metaTitle").textContent = map.title;
    $("metaArtist").textContent = map.artist + " · [" + map.version + "]";
    $("metaCreator").textContent = (zh ? "制谱者：" : "Mapper: ") + map.creator;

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
    $("mBpm").textContent = bpmStr + (map.uninheritedCount > 1 ? " (" + map.uninheritedCount + " pts)" : "");

    var objText = map.mode === 3
      ? map.hitObjects.length + " (" + map.counts.circle + "R / " + map.counts.hold + "LN)"
      : map.hitObjects.length + " (" + map.counts.circle + "C / " + map.counts.slider + "S)";
    $("mObjects").textContent = objText;
    $("mNps").textContent = map.avgNps.toFixed(1) + " / " + map.peakNps.toFixed(1) + " NPS";
    $("mStats").textContent = (map.mode === 3 ? (map.keyCount + "K") : ("CS" + map.cs)) +
      " · AR" + map.ar + " · OD" + map.od + " · HP" + map.hp;

    // Difficulty spread / spike diagnostic
    var diag = $("diagBox");
    if (diag) {
      var ratio = map.spikeRatio;
      var msg;
      if (ratio >= 2.2) {
        msg = zh
          ? "⚠️ <strong>检测到明显难度分化</strong>（峰值密度约为均值的 " + ratio.toFixed(1) + " 倍）。上方波形中金/粉高亮段为高密度高潮，重制时可尝试降低 temperature 或添加 expression/simple。"
          : "⚠️ <strong>Noticeable difficulty spike</strong> (peak is " + ratio.toFixed(1) + "× avg NPS). Highlighted sections in the waveform show dense drops.";
      } else if (ratio >= 1.65) {
        msg = zh
          ? "✨ <strong>难度起伏自然</strong>（峰值约为均值的 " + ratio.toFixed(1) + " 倍），高潮段略偏紧凑，可点击波形高亮处直接跳听试看。"
          : "✨ <strong>Natural dynamic contrast</strong> (peak " + ratio.toFixed(1) + "× avg NPS). Click waveform peaks to scrub directly.";
      } else {
        msg = zh
          ? "✅ <strong>全曲密度分布非常平稳</strong>（峰值仅为均值的 " + ratio.toFixed(1) + " 倍），非常适合稳定练习。"
          : "✅ <strong>Very even pacing</strong> (peak " + ratio.toFixed(1) + "× avg NPS), ideal for consistent practice.";
      }
      diag.innerHTML = msg;
    }

    // Mania lane balance visualization
    var laneBox = $("laneBox");
    var laneBars = $("laneBars");
    if (laneBox && laneBars) {
      if (map.mode === 3 && map.laneCounts && map.laneCounts.length) {
        laneBox.hidden = false;
        var maxL = Math.max.apply(null, map.laneCounts) || 1;
        laneBars.innerHTML = map.laneCounts.map(function (c, idx) {
          var pct = Math.max(8, Math.round((c / maxL) * 100));
          return '<div class="lane-col"><div class="lane-fill" style="height:' + pct + '%" title="K' + (idx + 1) + ': ' + c + '"></div><span class="lane-lbl">K' + (idx + 1) + '·' + c + '</span></div>';
        }).join("");
      } else {
        laneBox.hidden = true;
      }
    }

    // Mania scroll-speed control visibility
    var scrollCtl = $("scrollCtl");
    if (scrollCtl) scrollCtl.hidden = map.mode !== 3;

    // AI Stamp compliance badge
    var badge = $("stampBadge");
    if (badge) {
      if (map.hasAiStamp) {
        badge.className = "badge ok";
        badge.textContent = zh ? "✓ 已含 AI·私用标识" : "✓ AI-Only Stamped";
      } else {
        badge.className = "badge warn";
        badge.textContent = zh ? "未检测到 AI 标识" : "Missing AI Stamp";
      }
    }
    var exportBtn = $("stampExportBtn");
    if (exportBtn) exportBtn.disabled = false;
  }

  function selectDifficulty(idx) {
    var map = state.maps[idx];
    if (!map) return;
    setPlaying(false);
    state.activeMap = map;
    state.virtualTimeMs = 0;

    // Resolve matching audio & background inside .osz if available
    revokeUrls();
    if (state.zipEntries) {
      var audioTarget = (map.audioFilename || "").toLowerCase();
      var audioEntry = state.zipEntries.find(function (e) { return e.name.toLowerCase().endsWith(audioTarget) && audioTarget; })
        || state.zipEntries.find(function (e) { return /\.(mp3|ogg|wav)$/i.test(e.name); });
      if (audioEntry) {
        var mime = audioEntry.name.toLowerCase().endsWith(".ogg") ? "audio/ogg" : "audio/mpeg";
        state.audioUrl = URL.createObjectURL(new Blob([audioEntry.data], { type: mime }));
        audioEl.src = state.audioUrl;
        audioEl.playbackRate = parseFloat($("rateSelect").value) || 1;
      }
      if (map.bgFilename) {
        var bgTarget = map.bgFilename.toLowerCase();
        var bgEntry = state.zipEntries.find(function (e) { return e.name.toLowerCase().endsWith(bgTarget); });
        if (bgEntry) {
          state.bgUrl = URL.createObjectURL(new Blob([bgEntry.data]));
        }
      }
    }

    if (player) player.setBeatmap(map, state.bgUrl);
    $("dropOverlay").classList.add("is-loaded");
    if (timelineBox) timelineBox.classList.add("is-loaded");

    // Highlight active diff pill
    document.querySelectorAll(".diff-pill").forEach(function (el, i) {
      el.classList.toggle("is-active", i === idx);
    });

    renderTelemetry(map);
    syncPlayBtn();
    drawDensityTimeline();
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
        state.sourceKind = "osz";
        state.sourceName = file.name;
        state.zipEntries = entries;
        state.maps = parsed;
      } else if (lower.endsWith(".osu")) {
        var txt = await file.text();
        state.sourceKind = "osu";
        state.sourceName = file.name;
        state.zipEntries = null;
        state.maps = [window.QxOsu.parseBeatmap(txt, file.name)];
      } else if (/\.(mp3|ogg|wav)$/i.test(lower) && state.activeMap) {
        // Allow dropping matching audio onto an already-loaded .osu
        if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
        state.audioUrl = URL.createObjectURL(file);
        audioEl.src = state.audioUrl;
        showToast(lang === "en" ? "Loaded local audio track!" : "已挂接本地伴奏，点击播放即可同步预览！");
        return;
      } else {
        showToast(lang === "en" ? "Please drop a .osz or .osu file" : "请拖入 .osz 或 .osu 谱面文件");
        return;
      }

      // Render difficulty switcher pills
      var pillsEl = $("diffPills");
      pillsEl.innerHTML = "";
      state.maps.forEach(function (m, i) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "diff-pill" + (i === 0 ? " is-active" : "");
        b.textContent = m.version;
        b.addEventListener("click", function () { selectDifficulty(i); });
        pillsEl.appendChild(b);
      });

      selectDifficulty(0);
      showToast(lang === "en" ? ("Loaded " + file.name + " (100% offline)") : ("已本地解析：" + file.name));
    } catch (err) {
      showToast((lang === "en" ? "Failed to parse file: " : "解析失败：") + (err && err.message ? err.message : err));
    }
  }

  /* ── 5. One-Click AI Compliance Stamp & Export ── */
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
      outName = /\[AI/i.test(state.sourceName)
        ? state.sourceName
        : state.sourceName.replace(/\.osu$/i, "") + " [AI - Private Only].osu";
    }

    var a = document.createElement("a");
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    showToast(lang === "en" ? "Exported with [AI - Private Only] & DO-NOT-UPLOAD tags!" : "已写入 AI 防上传标识并导出到本地！");
  }

  /* ── 6. Wire Events & 60fps Render Loop ── */
  var stageWrap = $("stageWrap");
  var fileInput = $("fileInput");
  var openBtn = $("openFileBtn");
  var dropOverlay = $("dropOverlay");

  if (openBtn) openBtn.addEventListener("click", function () { fileInput.click(); });
  if (dropOverlay) dropOverlay.addEventListener("click", function () { fileInput.click(); });
  if (fileInput) fileInput.addEventListener("change", function () {
    var f = fileInput.files && fileInput.files[0];
    if (!f) return;
    loadLocalFile(f).finally(function () { fileInput.value = ""; });
  });

  if (stageWrap) {
    ["dragenter", "dragover"].forEach(function (ev) {
      stageWrap.addEventListener(ev, function (e) { e.preventDefault(); stageWrap.classList.add("is-dragover"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      stageWrap.addEventListener(ev, function (e) { e.preventDefault(); stageWrap.classList.remove("is-dragover"); });
    });
    stageWrap.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        loadLocalFile(e.dataTransfer.files[0]);
      }
    });
  }

  $("playBtn").addEventListener("click", function () { setPlaying(!state.playing); });
  $("stampExportBtn").addEventListener("click", exportStamped);
  $("langBtn").addEventListener("click", function () {
    lang = lang === "zh" ? "en" : "zh";
    localStorage.setItem(LANG_KEY, lang);
    applyLang();
  });

  $("volRange").addEventListener("input", function (e) {
    audioEl.volume = parseFloat(e.target.value) || 0;
  });
  $("rateSelect").addEventListener("change", function (e) {
    audioEl.playbackRate = parseFloat(e.target.value) || 1;
  });
  $("scrollRange").addEventListener("input", function (e) {
    var v = parseInt(e.target.value, 10) || 22;
    if (player) player.scrollSpeed = v;
    $("scrollVal").textContent = String(v);
  });

  audioEl.addEventListener("ended", function () {
    state.playing = false;
    syncPlayBtn();
  });

  // Timeline click & drag scrubbing
  var timelineBox = $("timelineBox");
  var scrubbing = false;
  function scrubFromEvent(e) {
    if (!state.activeMap || !timelineBox) return;
    var r = timelineBox.getBoundingClientRect();
    var frac = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    seekToMs(frac * totalDurationMs());
    drawDensityTimeline();
  }
  if (timelineBox) {
    timelineBox.addEventListener("pointerdown", function (e) {
      scrubbing = true;
      timelineBox.setPointerCapture(e.pointerId);
      scrubFromEvent(e);
    });
    timelineBox.addEventListener("pointermove", function (e) { if (scrubbing) scrubFromEvent(e); });
    timelineBox.addEventListener("pointerup", function () { scrubbing = false; });
  }

  // Space to play/pause
  document.addEventListener("keydown", function (e) {
    if (e.code === "Space" && state.activeMap && gate && gate.hidden) {
      if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) return;
      e.preventDefault();
      setPlaying(!state.playing);
    }
  });

  window.addEventListener("resize", function () {
    if (player) player.resize();
    drawDensityTimeline();
  });

  function tick(ts) {
    if (!state.lastFrameTs) state.lastFrameTs = ts;
    var dt = Math.min(60, ts - state.lastFrameTs);
    state.lastFrameTs = ts;

    if (state.playing && !state.audioUrl && state.activeMap) {
      var rate = parseFloat($("rateSelect").value) || 1;
      state.virtualTimeMs += dt * rate;
      if (state.virtualTimeMs >= totalDurationMs()) {
        state.virtualTimeMs = 0;
        state.playing = false;
        syncPlayBtn();
      }
    }

    var now = currentTimeMs();
    if (player) player.render(now);
    if (state.activeMap) {
      $("timeReadout").textContent = fmtTime(now) + " / " + fmtTime(totalDurationMs());
      drawDensityTimeline();
    }
    requestAnimationFrame(tick);
  }

  applyLang();
  syncPlayBtn();
  requestAnimationFrame(tick);
})();
