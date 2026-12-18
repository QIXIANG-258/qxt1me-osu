/* High-DPI 60fps Beatmap Renderer with Multi-Skin Engine
 * Built-in skins (100% original procedural Canvas vector art):
 *   - "yugen"   : Minimalist tribute to Yugen — matte translucent circles, razor-thin white rims,
 *                 slender sans numerals, dark translucent sliders with thin crisp border & hollow
 *                 double-ring slider ball, iconic ice-cyan cursor ring & silky trail, crisp white/cyan Mania bars.
 *   - "studio"  : Darkroom Acoustic Console default — cover-synced dynamic accent, warm ivory + accent lanes, QX Serif combo.
 *   - "minimal" : Monochrome high-contrast DT/readability skin — pure white rings/bars + warm gold cursor.
 */
(function (root) {
  "use strict";

  var YUGEN_COMBOS = ["#56d4ff", "#ff7498", "#6ee7b7", "#ffd166"];
  var MINIMAL_COMBOS = ["#f2f4f8", "#cbd5e1", "#e2e8f0", "#ffffff"];

  function arToPreempt(ar) {
    if (ar < 5) return 1200 + (600 * (5 - ar)) / 5;
    if (ar > 5) return 1200 - (750 * (ar - 5)) / 5;
    return 1200;
  }

  function evalBezier(pts, t) {
    var cur = pts.slice();
    while (cur.length > 1) {
      var next = [];
      for (var i = 0; i < cur.length - 1; i++) {
        next.push({
          x: cur[i].x + (cur[i + 1].x - cur[i].x) * t,
          y: cur[i].y + (cur[i + 1].y - cur[i].y) * t
        });
      }
      cur = next;
    }
    return cur[0];
  }

  function samplePerfectArc(p0, p1, p2) {
    var d = 2 * (p0.x * (p1.y - p2.y) + p1.x * (p2.y - p0.y) + p2.x * (p0.y - p1.y));
    if (Math.abs(d) < 1e-3) return null;
    var p0s = p0.x * p0.x + p0.y * p0.y;
    var p1s = p1.x * p1.x + p1.y * p1.y;
    var p2s = p2.x * p2.x + p2.y * p2.y;
    var cx = (p0s * (p1.y - p2.y) + p1s * (p2.y - p0.y) + p2s * (p0.y - p1.y)) / d;
    var cy = (p0s * (p2.x - p1.x) + p1s * (p0.x - p2.x) + p2s * (p1.x - p0.x)) / d;
    var r = Math.hypot(p0.x - cx, p0.y - cy);
    if (!isFinite(r) || r > 4000 || r < 2) return null;

    var a0 = Math.atan2(p0.y - cy, p0.x - cx);
    var a1 = Math.atan2(p1.y - cy, p1.x - cx);
    var a2 = Math.atan2(p2.y - cy, p2.x - cx);

    function normPos(a) { return ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); }
    var d1 = normPos(a1 - a0);
    var d2 = normPos(a2 - a0);
    var sweep = d1 < d2 ? d2 : -(Math.PI * 2 - d2);

    var steps = Math.max(16, Math.min(44, Math.ceil(Math.abs(sweep) * r / 14)));
    var poly = [];
    for (var i = 0; i <= steps; i++) {
      var ang = a0 + sweep * (i / steps);
      poly.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
    }
    return poly;
  }

  function sampleSlider(obj) {
    if (obj._poly) return obj._poly;
    var pts = obj.points || [{ x: obj.x, y: obj.y }];
    if (pts.length <= 1) {
      obj._poly = pts;
      obj._lens = [0];
      obj._totalLen = 1;
      obj._endPt = pts[0];
      return pts;
    }

    var poly = null;
    if (obj.curveType === "P" && pts.length === 3) {
      poly = samplePerfectArc(pts[0], pts[1], pts[2]);
    }

    if (!poly) {
      var segs = [];
      var cur = [pts[0]];
      for (var i = 1; i < pts.length; i++) {
        if (pts[i].x === pts[i - 1].x && pts[i].y === pts[i - 1].y && cur.length > 1) {
          segs.push(cur);
          cur = [pts[i]];
        } else {
          cur.push(pts[i]);
        }
      }
      if (cur.length) segs.push(cur);

      poly = [];
      for (var s = 0; s < segs.length; s++) {
        var seg = segs[s];
        if (seg.length === 2 || obj.curveType === "L") {
          for (var k = 0; k < seg.length; k++) poly.push(seg[k]);
        } else {
          var steps = Math.min(32, Math.max(12, seg.length * 6));
          for (var u = 0; u <= steps; u++) {
            poly.push(evalBezier(seg, u / steps));
          }
        }
      }
    }

    var lens = [0];
    var total = 0;
    var trimmed = [poly[0]];
    var maxLen = obj.pixelLength > 5 ? obj.pixelLength : 1e9;
    for (var p = 1; p < poly.length; p++) {
      var segLen = Math.hypot(poly[p].x - poly[p - 1].x, poly[p].y - poly[p - 1].y);
      if (segLen < 0.001) continue;
      if (total + segLen >= maxLen) {
        var rem = (maxLen - total) / segLen;
        trimmed.push({
          x: poly[p - 1].x + (poly[p].x - poly[p - 1].x) * rem,
          y: poly[p - 1].y + (poly[p].y - poly[p - 1].y) * rem
        });
        total = maxLen;
        lens.push(total);
        break;
      }
      total += segLen;
      trimmed.push(poly[p]);
      lens.push(total);
    }

    obj._poly = trimmed;
    obj._lens = lens;
    obj._totalLen = Math.max(1, total);
    obj._endPt = trimmed[trimmed.length - 1];
    return trimmed;
  }

  function pointOnSlider(obj, frac) {
    var poly = sampleSlider(obj);
    if (poly.length <= 1) return poly[0];
    var target = Math.max(0, Math.min(1, frac)) * obj._totalLen;
    var lens = obj._lens;
    for (var i = 1; i < lens.length; i++) {
      if (lens[i] >= target) {
        var span = Math.max(0.001, lens[i] - lens[i - 1]);
        var t = (target - lens[i - 1]) / span;
        return {
          x: poly[i - 1].x + (poly[i].x - poly[i - 1].x) * t,
          y: poly[i - 1].y + (poly[i].y - poly[i - 1].y) * t
        };
      }
    }
    return poly[poly.length - 1];
  }

  function sliderEndPosition(obj) {
    sampleSlider(obj);
    return (obj.slides % 2 === 0) ? { x: obj.x, y: obj.y } : obj._endPt;
  }

  function lanePalette(skin, keyCount, accentHex) {
    var outer, inner, midCol, aux;
    if (skin === "yugen") {
      // Classic Yugen Mania: crisp white outer bars + ice cyan inner bars + soft gold center
      outer = "#f4f7fb";
      inner = "#56d4ff";
      aux = "#ff7498";
      midCol = "#ffd166";
    } else if (skin === "minimal") {
      outer = "#f8fafc";
      inner = "#94a3b8";
      aux = "#cbd5e1";
      midCol = "#ffd166";
    } else {
      // Studio darkroom: warm ivory outer + dynamic cover accent inner
      outer = "#e6e4de";
      inner = accentHex || "#e8729e";
      aux = "#a992ee";
      midCol = "#e2b054";
    }
    if (keyCount === 4) return [outer, inner, inner, outer];
    if (keyCount === 5) return [outer, inner, midCol, inner, outer];
    if (keyCount === 6) return [outer, inner, aux, aux, inner, outer];
    if (keyCount === 7) return [outer, inner, outer, midCol, outer, inner, outer];
    var arr = [];
    for (var i = 0; i < keyCount; i++) {
      var mid = (keyCount - 1) / 2;
      if (keyCount % 2 === 1 && i === mid) arr.push(midCol);
      else arr.push(i % 2 === 0 ? outer : inner);
    }
    return arr;
  }

  function easeOutCubic(t) {
    var inv = 1 - Math.max(0, Math.min(1, t));
    return 1 - inv * inv * inv;
  }

  function easeInOutQuad(t) {
    t = Math.max(0, Math.min(1, t));
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function QxPlayer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.map = null;
    this.bgImage = null;
    this.skin = "yugen";
    this.scrollSpeed = 22;
    this.timeMs = 0;
    this._idleT = 0;
    this.accentRgb = [232, 114, 158];
    this.accent2Rgb = [112, 184, 232];
    this._trail = [];
    this._lastTimeMs = -1;
    this._lastCombo = 0;
    this._comboPop = 0;
    this.resize();
  }

  QxPlayer.prototype.setSkin = function (skin) {
    if (skin === "yugen" || skin === "studio" || skin === "minimal") {
      this.skin = skin;
      this._trail = [];
    }
  };

  QxPlayer.prototype.setAccent = function (rgb1, rgb2) {
    if (rgb1 && rgb1.length === 3) this.accentRgb = rgb1;
    if (rgb2 && rgb2.length === 3) this.accent2Rgb = rgb2;
  };

  QxPlayer.prototype.accentCss = function (alpha) {
    var c = this.skin === "yugen" ? [86, 212, 255]
      : (this.skin === "minimal" ? [255, 209, 102] : this.accentRgb);
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + alpha + ")";
  };

  QxPlayer.prototype.accentHex = function () {
    var c = this.accentRgb;
    return "#" + [c[0], c[1], c[2]].map(function (v) {
      var h = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return h.length < 2 ? "0" + h : h;
    }).join("");
  };

  QxPlayer.prototype._comboColorFor = function (obj) {
    var idx = (obj.comboGroup || 0);
    if (this.skin === "yugen") return YUGEN_COMBOS[idx % YUGEN_COMBOS.length];
    if (this.skin === "minimal") return MINIMAL_COMBOS[idx % MINIMAL_COMBOS.length];
    return obj.comboColor || "#e8729e";
  };

  QxPlayer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(320, Math.round(rect.width || 800));
    var h = Math.max(200, Math.round(rect.height || 450));
    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  };

  QxPlayer.prototype.setBeatmap = function (map, bgUrl) {
    this.map = map;
    this.bgImage = null;
    this._trail = [];
    this._lastTimeMs = -1;
    this._lastCombo = 0;
    this._comboPop = 0;
    if (bgUrl) {
      var img = new Image();
      var self = this;
      img.onload = function () { self.bgImage = img; if (self.onBgLoad) self.onBgLoad(); };
      img.src = bgUrl;
    }
  };

  QxPlayer.prototype.render = function (timeMs, audioData) {
    var now = timeMs || 0;
    if (Math.abs(now - this._lastTimeMs) > 220) {
      this._trail = [];
    }
    this._lastTimeMs = now;
    this.timeMs = now;
    this._idleT += 0.016;
    this._comboPop = Math.max(0, this._comboPop - 0.08);

    var bass = (audioData && audioData.bass) || 0;
    var spectrum = (audioData && audioData.spectrum) || null;

    var ctx = this.ctx;
    var W = this.w, H = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    this._drawStageBg(ctx, W, H, bass);

    if (!this.map) {
      this._drawIdleStage(ctx, W, H);
      return;
    }

    if (spectrum) {
      this._drawSpectrumEdge(ctx, W, H, spectrum);
    }

    if (this.map.mode === 3) this._drawMania(ctx, W, H, now, bass);
    else if (this.map.mode === 1) this._drawTaiko(ctx, W, H, now, bass);
    else if (this.map.mode === 2) this._drawCatch(ctx, W, H, now, bass);
    else this._drawStandard(ctx, W, H, now, bass);

    this._drawBreakIndicator(ctx, W, H, now);
  };

  /* Minimalist in-stage countdown ring during intro / mid-song break */
  QxPlayer.prototype._drawBreakIndicator = function (ctx, W, H, now) {
    var breaks = this.map && this.map.breaks;
    if (!breaks || !breaks.length) return;
    var active = null;
    for (var i = 0; i < breaks.length; i++) {
      var b = breaks[i];
      if (b.kind === "outro") continue;
      if (now >= b.start && now < b.end - 750) {
        active = b;
        break;
      }
    }
    if (!active) return;

    var span = Math.max(1, (active.end - 750) - active.start);
    var remMs = Math.max(0, active.end - now);
    var prog = Math.max(0, Math.min(1, (now - active.start) / span));
    var cx = W / 2;
    var cy = this.map.mode === 3 ? Math.round(H * 0.34) : Math.round(H * 0.50);
    var r = 34;

    ctx.save();
    // Subtle dark backing disc so indicator reads crisply even over Mania highway
    ctx.beginPath();
    ctx.arc(cx, cy, r + 10, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(10, 11, 14, 0.56)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(242, 246, 252, 0.14)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - prog));
    ctx.strokeStyle = this.accentCss("0.88");
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "500 9px ui-monospace, Consolas, monospace";
    ctx.fillStyle = "rgba(242, 246, 252, 0.52)";
    ctx.fillText(active.kind === "intro" ? "INTRO" : "BREAK", cx, cy - 8);

    ctx.font = "500 14px \"MiSansNum\", ui-monospace, Consolas, monospace";
    ctx.fillStyle = "rgba(242, 246, 252, 0.92)";
    ctx.fillText((remMs / 1000).toFixed(1) + "s", cx, cy + 8);
    ctx.restore();
  };

  QxPlayer.prototype._drawStageBg = function (ctx, W, H, bass) {
    ctx.fillStyle = this.skin === "minimal" ? "#07080a" : "#0b0b0c";
    ctx.fillRect(0, 0, W, H);

    if (this.bgImage) {
      var iw = this.bgImage.width, ih = this.bgImage.height;
      var sc = Math.max(W / iw, H / ih) * (1 + bass * 0.016);
      var dw = iw * sc, dh = ih * sc;
      var baseAlpha = this.skin === "minimal" ? 0.10 : (this.skin === "yugen" ? 0.19 : 0.24);
      ctx.save();
      ctx.globalAlpha = baseAlpha + bass * 0.05;
      ctx.drawImage(this.bgImage, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
    }

    var g = ctx.createRadialGradient(W * 0.5, H * 0.48, 24, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    g.addColorStop(0, this.accentCss((0.038 + bass * 0.075).toFixed(3)));
    g.addColorStop(0.55, "rgba(10, 11, 14, 0.78)");
    g.addColorStop(1, "rgba(7, 8, 10, 0.97)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Subtle darkroom calibration corner ticks
    var m = 16, tick = 8;
    ctx.strokeStyle = this.skin === "yugen" ? "rgba(214, 240, 255, 0.15)" : "rgba(242, 241, 237, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(m, m + tick); ctx.lineTo(m, m); ctx.lineTo(m + tick, m);
    ctx.moveTo(W - m - tick, m); ctx.lineTo(W - m, m); ctx.lineTo(W - m, m + tick);
    ctx.moveTo(m, H - m - tick); ctx.lineTo(m, H - m); ctx.lineTo(m + tick, H - m);
    ctx.moveTo(W - m - tick, H - m); ctx.lineTo(W - m, H - m); ctx.lineTo(W - m, H - m - tick);
    ctx.stroke();
  };

  QxPlayer.prototype._drawSpectrumEdge = function (ctx, W, H, spectrum) {
    var n = spectrum.length;
    if (!n) return;
    var barW = W / n;
    var maxH = Math.min(40, H * 0.10);
    ctx.save();
    for (var i = 0; i < n; i++) {
      var v = spectrum[i];
      if (v < 0.02) continue;
      var bh = v * maxH;
      var x = i * barW;
      ctx.fillStyle = i < n * 0.38
        ? this.accentCss((0.18 + v * 0.28).toFixed(3))
        : "rgba(242, 244, 248, " + (0.07 + v * 0.14).toFixed(3) + ")";
      ctx.fillRect(x + 1, H - bh, Math.max(1.5, barW - 2.5), bh);
    }
    ctx.restore();
  };

  QxPlayer.prototype._drawIdleStage = function (ctx, W, H) {
    var cx = W / 2, cy = H / 2;
    var t = this._idleT;
    var baseR = Math.min(W, H) * 0.22;

    ctx.strokeStyle = "rgba(242, 241, 237, 0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 28); ctx.lineTo(cx, H - 28);
    ctx.moveTo(28, cy); ctx.lineTo(W - 28, cy);
    ctx.stroke();

    for (var i = 0; i < 3; i++) {
      var phase = (t * 0.28 + i * 0.333) % 1;
      var r = baseR * (2.2 - phase * 1.35);
      var alpha = Math.sin(phase * Math.PI) * 0.22;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = i === 0
        ? this.accentCss(alpha.toFixed(3))
        : "rgba(242, 241, 237, " + (alpha * 0.8).toFixed(3) + ")";
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.06);
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, baseR * 1.42, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(242, 241, 237, 0.10)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  };

  /* ── osu!mania Renderer (Yugen / Studio / Minimal Skins) ── */
  QxPlayer.prototype._drawMania = function (ctx, W, H, now, bass) {
    var map = this.map;
    var skin = this.skin;
    var isYugen = skin === "yugen";
    var K = map.keyCount || 4;
    var cols = lanePalette(skin, K, this.accentHex());
    var laneW = Math.min(64, Math.max(30, Math.floor((W * 0.50) / K)));
    var stageW = laneW * K;
    var x0 = Math.round((W - stageW) / 2);
    var judgeY = Math.round(H * 0.84);
    var noteH = isYugen
      ? Math.max(11, Math.round(laneW * 0.21))
      : Math.max(12, Math.round(laneW * 0.24));
    var visibleMs = Math.max(320, Math.round(13800 / Math.max(10, this.scrollSpeed)));
    var pxPerMs = judgeY / visibleMs;

    // Highway backdrop
    ctx.fillStyle = isYugen ? "rgba(7, 9, 12, 0.92)" : "rgba(10, 10, 12, 0.88)";
    ctx.fillRect(x0, 0, stageW, H);
    ctx.strokeStyle = isYugen ? "rgba(216, 242, 255, 0.20)" : "rgba(242, 241, 237, 0.16)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, -1, stageW - 1, H + 2);

    // Subtle column dividers
    for (var c = 0; c < K; c++) {
      var lx = x0 + c * laneW;
      if (!isYugen && c % 2 === 1) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.018)";
        ctx.fillRect(lx, 0, laneW, judgeY);
      }
      if (c > 0) {
        ctx.beginPath();
        ctx.moveTo(lx + 0.5, 0);
        ctx.lineTo(lx + 0.5, H);
        ctx.strokeStyle = isYugen ? "rgba(255, 255, 255, 0.048)" : "rgba(242, 241, 237, 0.065)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // BPM Measure & Beat Barlines
    var beats = map.beatLines || [];
    for (var b = 0; b < beats.length; b++) {
      var bl = beats[b];
      if (bl.time > now + visibleMs) break;
      if (bl.time < now - 40) continue;
      var by = judgeY - (bl.time - now) * pxPerMs;
      if (by < 0 || by > judgeY) continue;
      ctx.beginPath();
      ctx.moveTo(x0 + 1, by);
      ctx.lineTo(x0 + stageW - 1, by);
      ctx.strokeStyle = bl.isMeasure ? "rgba(242, 246, 252, 0.20)" : "rgba(242, 246, 252, 0.05)";
      ctx.lineWidth = bl.isMeasure ? 1.15 : 1;
      ctx.stroke();
    }

    var flashes = new Array(K).fill(0);
    var holding = new Array(K).fill(false);
    var objs = map.hitObjects;
    var minStart = now - 260;
    var maxStart = now + visibleMs + 80;
    var passedCount = 0;

    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time <= now) passedCount++;
      if (o.time > maxStart) break;
      if (o.endTime < minStart) continue;

      var lane = o.lane || 0;
      var col = cols[lane % cols.length];
      var pad = isYugen ? 3 : 4;
      var nx = x0 + lane * laneW + pad;
      var nw = laneW - pad * 2;
      var headY = judgeY - (o.time - now) * pxPerMs;

      if (o.kind === "hold" && now >= o.time && now <= o.endTime) {
        flashes[lane] = 1;
        holding[lane] = true;
      } else if (Math.abs(o.time - now) < 95) {
        var f = 1 - Math.abs(o.time - now) / 95;
        if (f > flashes[lane]) flashes[lane] = f;
      }

      // Long note body
      if (o.kind === "hold") {
        var tailY = judgeY - (o.endTime - now) * pxPerMs;
        var clampedHead = Math.min(judgeY, headY);
        var clampedTail = Math.max(-24, tailY);
        if (clampedHead > clampedTail) {
          var bodyInset = isYugen ? 7 : 5;
          var bodyX = nx + bodyInset;
          var bodyW = Math.max(4, nw - bodyInset * 2);
          ctx.save();
          ctx.globalAlpha = isYugen ? 0.36 : 0.28;
          ctx.fillStyle = col;
          ctx.fillRect(bodyX, clampedTail, bodyW, clampedHead - clampedTail);
          ctx.globalAlpha = 0.78;
          ctx.fillRect(bodyX, clampedTail, 1.5, clampedHead - clampedTail);
          ctx.fillRect(bodyX + bodyW - 1.5, clampedTail, 1.5, clampedHead - clampedTail);
          ctx.beginPath();
          ctx.roundRect(bodyX - 1, clampedTail - 2.5, bodyW + 2, 5, isYugen ? 1.5 : 3);
          ctx.fill();
          ctx.restore();
        }
      }

      // Note head bar
      if (headY <= judgeY + 8 && headY >= -noteH) {
        ctx.save();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(nx, headY - noteH, nw, noteH, isYugen ? 1.5 : 3);
        ctx.fill();
        if (isYugen) {
          // Razor-crisp Yugen top & bottom thin highlight
          ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
          ctx.fillRect(nx + 2, headY - noteH + 1, nw - 4, 1.5);
        } else {
          ctx.fillStyle = "rgba(255, 255, 255, 0.56)";
          ctx.fillRect(nx + 3, headY - noteH + 2, nw - 6, 2);
          ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
          ctx.fillRect(nx + 2, headY - 2.5, nw - 4, 2);
        }
        ctx.restore();
      }
    }

    if (passedCount > this._lastCombo) this._comboPop = 1;
    this._lastCombo = passedCount;

    // Judgement line
    if (isYugen) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.fillRect(x0, judgeY - 1, stageW, 2);
      ctx.fillStyle = "rgba(86, 212, 255, " + (0.28 + bass * 0.25).toFixed(3) + ")";
      ctx.fillRect(x0, judgeY - 3, stageW, 6);
    } else {
      var jg = ctx.createLinearGradient(x0, judgeY, x0 + stageW, judgeY);
      jg.addColorStop(0, "rgba(242, 241, 237, 0.45)");
      jg.addColorStop(0.5, this.accentCss((0.78 + bass * 0.22).toFixed(3)));
      jg.addColorStop(1, "rgba(242, 241, 237, 0.45)");
      ctx.fillStyle = jg;
      ctx.fillRect(x0, judgeY - 1.5, stageW, 3);
    }

    // Receptor keycaps + column hit beams
    var keys4 = ["D", "F", "J", "K"];
    var keys7 = ["S", "D", "F", "SP", "J", "K", "L"];
    for (var k = 0; k < K; k++) {
      var rx = x0 + k * laneW;
      var fl = flashes[k];

      if (fl > 0.02) {
        var beamH = isYugen ? (105 + fl * 55) : (88 + fl * 46);
        var fg = ctx.createLinearGradient(0, judgeY - beamH, 0, judgeY);
        fg.addColorStop(0, "transparent");
        fg.addColorStop(1, cols[k % cols.length]);
        ctx.save();
        ctx.globalAlpha = fl * (holding[k] ? 0.30 : 0.24);
        ctx.fillStyle = fg;
        ctx.fillRect(rx + 1, judgeY - beamH, laneW - 2, beamH);
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = fl * 0.90;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(rx + 3, judgeY - 2, laneW - 6, 4);
        ctx.restore();
      }

      var keyTop = judgeY + 5 + (fl > 0.2 ? 1.5 : 0);
      var keyH = Math.max(24, H - judgeY - 12);
      ctx.fillStyle = fl > 0.05
        ? (isYugen ? "rgba(86, 212, 255, " + (0.08 + fl * 0.16).toFixed(3) + ")" : "rgba(242, 241, 237, " + (0.06 + fl * 0.14).toFixed(3) + ")")
        : "rgba(255, 255, 255, 0.025)";
      ctx.strokeStyle = fl > 0.05 ? cols[k % cols.length] : "rgba(242, 241, 237, 0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(rx + 3, keyTop, laneW - 6, keyH, isYugen ? 2 : 3);
      ctx.fill();
      ctx.stroke();

      var label = K === 4 ? keys4[k] : (K === 7 ? keys7[k] : String(k + 1));
      ctx.fillStyle = fl > 0.1 ? "#ffffff" : "rgba(242, 241, 237, 0.36)";
      ctx.font = "500 11px ui-monospace, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, rx + laneW / 2, keyTop + keyH / 2);
    }

    // Left-wing Combo Readout (zero note overlap)
    if (passedCount > 0) {
      var popScale = 1 + this._comboPop * 0.10;
      var comboX = x0 >= 100 ? Math.round(x0 * 0.5) : W / 2;
      var comboY = x0 >= 100 ? Math.round(H * 0.48) : Math.round(H * 0.18);
      ctx.save();
      ctx.translate(comboX, comboY);
      ctx.scale(popScale, popScale);
      ctx.font = isYugen
        ? ("400 " + (x0 >= 100 ? 36 : 28) + "px \"MiSansNum\", \"Segoe UI\", sans-serif")
        : ("600 " + (x0 >= 100 ? 34 : 26) + "px \"QX Serif\", Georgia, serif");
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = x0 >= 100 ? "rgba(244, 247, 251, 0.90)" : "rgba(244, 247, 251, 0.52)";
      ctx.fillText(String(passedCount), 0, 0);
      ctx.font = "500 9.5px ui-monospace, Consolas, monospace";
      ctx.fillStyle = isYugen ? "rgba(86, 212, 255, 0.62)" : "rgba(242, 241, 237, 0.42)";
      ctx.fillText("COMBO", 0, x0 >= 100 ? 24 : 20);
      ctx.restore();
    }
  };

  /* ── osu!standard Renderer (Yugen / Studio / Minimal Skins) ── */
  QxPlayer.prototype._computeAutoCursor = function (objs, now) {
    if (!objs.length) return { x: 256, y: 192, active: false };
    var first = objs[0];
    if (now < first.time - 800) {
      return { x: 256, y: 192, active: false };
    }
    if (now < first.time) {
      var t0 = easeInOutQuad((now - (first.time - 800)) / 800);
      return {
        x: 256 + (first.x - 256) * t0,
        y: 192 + (first.y - 192) * t0,
        active: true
      };
    }

    var prev = first;
    var next = null;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time <= now) prev = o;
      else { next = o; break; }
    }

    if (prev.kind === "slider" && now <= prev.endTime) {
      var elapsed = now - prev.time;
      var dur = prev.slideDuration || Math.max(1, prev.endTime - prev.time);
      var slideIdx = Math.floor(elapsed / dur);
      var frac = (elapsed % dur) / dur;
      if (slideIdx % 2 === 1) frac = 1 - frac;
      var pt = pointOnSlider(prev, frac);
      return { x: pt.x, y: pt.y, active: true, pressing: true };
    }

    if (prev.kind === "spinner" && now <= prev.endTime) {
      var ang = (now - prev.time) * 0.022;
      return { x: 256 + Math.cos(ang) * 56, y: 192 + Math.sin(ang) * 56, active: true, pressing: true };
    }

    var startPt = prev.kind === "slider" ? sliderEndPosition(prev)
      : (prev.kind === "spinner" ? { x: 256, y: 192 } : { x: prev.x, y: prev.y });

    if (!next) {
      return { x: startPt.x, y: startPt.y, active: now <= prev.endTime + 1200 };
    }

    var gap = Math.max(1, next.time - prev.endTime);
    var travel = Math.min(gap, 420);
    var moveStart = next.time - travel;
    if (now < moveStart) {
      return { x: startPt.x, y: startPt.y, active: true };
    }
    var fracMove = easeInOutQuad((now - moveStart) / travel);
    var targetX = next.kind === "spinner" ? 256 : next.x;
    var targetY = next.kind === "spinner" ? 192 : next.y;
    var hitPulse = Math.abs(now - prev.time) < 75;
    return {
      x: startPt.x + (targetX - startPt.x) * fracMove,
      y: startPt.y + (targetY - startPt.y) * fracMove,
      active: true,
      pressing: hitPulse
    };
  };

  QxPlayer.prototype._drawStandard = function (ctx, W, H, now, bass) {
    var map = this.map;
    var skin = this.skin;
    var isYugen = skin === "yugen";
    var isMinimal = skin === "minimal";

    var padX = W * 0.11, padY = H * 0.10;
    var scale = Math.min((W - padX * 2) / 512, (H - padY * 2) / 384);
    var ox = (W - 512 * scale) / 2;
    var oy = (H - 384 * scale) / 2;

    // Playfield frame
    ctx.strokeStyle = isYugen ? "rgba(210, 236, 255, 0.08)" : "rgba(242, 241, 237, 0.08)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, 512 * scale, 384 * scale);

    var preempt = arToPreempt(map.ar);
    var fadeIn = Math.min(400, preempt * 0.6);
    var radius = (54.4 - 4.48 * map.cs) * scale;
    var objs = map.hitObjects;

    var visible = [];
    var passedCount = 0;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time <= now) passedCount++;
      if (o.time - preempt > now) break;
      if (o.endTime + 260 < now) continue;
      visible.push({ obj: o, idx: i });
    }

    if (passedCount > this._lastCombo) this._comboPop = 1;
    this._lastCombo = passedCount;

    // 1. Follow Points
    ctx.save();
    for (var f = 0; f < visible.length; f++) {
      var idx = visible[f].idx;
      var curObj = visible[f].obj;
      if (curObj.newCombo || curObj.kind === "spinner" || idx === 0) continue;
      var prevObj = objs[idx - 1];
      if (!prevObj || prevObj.kind === "spinner") continue;
      var fpStart = prevObj.kind === "slider" ? sliderEndPosition(prevObj) : { x: prevObj.x, y: prevObj.y };
      var dx = curObj.x - fpStart.x;
      var dy = curObj.y - fpStart.y;
      var dist = Math.hypot(dx, dy);
      if (dist < 48) continue;

      var span = Math.max(1, curObj.time - prevObj.endTime);
      var showStart = prevObj.endTime - preempt * 0.65;
      if (now < showStart || now > curObj.time) continue;

      var dots = Math.min(10, Math.max(2, Math.floor(dist / 32)));
      for (var d = 1; d < dots; d++) {
        var frac = d / dots;
        var dotTime = prevObj.endTime + span * frac;
        var a = now < dotTime
          ? Math.max(0, 1 - (dotTime - now) / (preempt * 0.55))
          : Math.max(0, 1 - (now - dotTime) / 170);
        if (a <= 0.03) continue;
        var px = ox + (fpStart.x + dx * frac) * scale;
        var py = oy + (fpStart.y + dy * frac) * scale;
        ctx.fillStyle = isYugen
          ? ("rgba(226, 246, 255, " + (a * 0.42).toFixed(3) + ")")
          : ("rgba(242, 241, 237, " + (a * 0.34).toFixed(3) + ")");
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.6, radius * (isYugen ? 0.068 : 0.085)), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 2. Hit Objects (back-to-front)
    for (var v = visible.length - 1; v >= 0; v--) {
      var obj = visible[v].obj;
      var col = this._comboColorFor(obj);
      var dt = obj.time - now;
      var alpha = 1;
      if (dt > preempt - fadeIn) alpha = Math.max(0, (preempt - dt) / fadeIn);
      else if (now > obj.endTime) alpha = Math.max(0, 1 - (now - obj.endTime) / 220);

      ctx.save();
      ctx.globalAlpha = alpha;

      // Spinner
      if (obj.kind === "spinner") {
        var cx = ox + 256 * scale, cy = oy + 192 * scale;
        var prog = Math.max(0, Math.min(1, (now - obj.time) / Math.max(1, obj.endTime - obj.time)));
        var maxR = Math.min(W, H) * 0.35;
        var sr = maxR * (1 - prog * 0.76);

        ctx.beginPath();
        ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
        ctx.strokeStyle = isYugen ? "rgba(216, 242, 255, 0.16)" : "rgba(242, 241, 237, 0.16)";
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, maxR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
        ctx.strokeStyle = isYugen ? "#56d4ff" : this.accentCss("0.88");
        ctx.lineWidth = isYugen ? 2.4 : 3;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(10, sr), 0, Math.PI * 2);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = isYugen ? 1.6 : 2;
        ctx.stroke();

        // Center crisp target ring
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0, Math.PI * 2);
        ctx.strokeStyle = isYugen ? "rgba(86, 212, 255, 0.85)" : "rgba(242, 241, 237, 0.65)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.restore();
        continue;
      }

      // Slider Body + Reverse Arrow
      if (obj.kind === "slider") {
        var poly = sampleSlider(obj);
        if (poly.length > 1) {
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(ox + poly[0].x * scale, oy + poly[0].y * scale);
          for (var p = 1; p < poly.length; p++) {
            ctx.lineTo(ox + poly[p].x * scale, oy + poly[p].y * scale);
          }
          if (isYugen) {
            // Iconic Yugen slider: razor-thin crisp white border + deep matte translucent track + faint color edge
            ctx.strokeStyle = "rgba(255, 255, 255, 0.86)";
            ctx.lineWidth = radius * 1.98;
            ctx.stroke();
            ctx.strokeStyle = "rgba(14, 17, 22, 0.86)";
            ctx.lineWidth = radius * 1.83;
            ctx.stroke();
            ctx.strokeStyle = col;
            ctx.globalAlpha = alpha * 0.14;
            ctx.lineWidth = radius * 1.72;
            ctx.stroke();
            ctx.globalAlpha = alpha;
          } else if (isMinimal) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
            ctx.lineWidth = radius * 1.96;
            ctx.stroke();
            ctx.strokeStyle = "rgba(10, 11, 13, 0.92)";
            ctx.lineWidth = radius * 1.78;
            ctx.stroke();
          } else {
            ctx.strokeStyle = "rgba(242, 241, 237, 0.72)";
            ctx.lineWidth = radius * 2;
            ctx.stroke();
            ctx.strokeStyle = "rgba(18, 18, 21, 0.90)";
            ctx.lineWidth = radius * 1.74;
            ctx.stroke();
            ctx.strokeStyle = col;
            ctx.globalAlpha = alpha * 0.30;
            ctx.lineWidth = radius * 1.54;
            ctx.stroke();
            ctx.globalAlpha = alpha;
          }

          // Reverse Arrow
          if (obj.slides > 1 && now <= obj.endTime) {
            var endPt = poly[poly.length - 1];
            var prevPt = poly[Math.max(0, poly.length - 3)];
            var revAng = Math.atan2(prevPt.y - endPt.y, prevPt.x - endPt.x);
            var rx = ox + endPt.x * scale;
            var ry = oy + endPt.y * scale;
            var pulse = 1 + bass * 0.14;
            ctx.save();
            ctx.translate(rx, ry);
            ctx.rotate(revAng);
            ctx.scale(pulse, pulse);
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = Math.max(1.8, radius * (isYugen ? 0.085 : 0.11));
            var as = radius * 0.34;
            ctx.beginPath();
            ctx.moveTo(-as * 0.55, -as * 0.65);
            ctx.lineTo(as * 0.45, 0);
            ctx.lineTo(-as * 0.55, as * 0.65);
            if (isYugen) {
              // Subtle double-chevron for signature crispness
              ctx.moveTo(-as * 1.05, -as * 0.46);
              ctx.lineTo(-as * 0.25, 0);
              ctx.lineTo(-as * 1.05, as * 0.46);
            }
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Hit Burst Ring
      var hx = ox + obj.x * scale, hy = oy + obj.y * scale;
      if (now >= obj.time && now <= obj.time + 230) {
        var burstP = (now - obj.time) / 230;
        var br = radius * (1 + easeOutCubic(burstP) * (isYugen ? 0.55 : 0.72));
        ctx.save();
        ctx.globalAlpha = (1 - burstP) * (isYugen ? 0.58 : 0.72);
        ctx.beginPath();
        ctx.arc(hx, hy, br, 0, Math.PI * 2);
        ctx.strokeStyle = isYugen ? "#ffffff" : col;
        ctx.lineWidth = (isYugen ? 1.5 : 2.2) * (1 - burstP * 0.5);
        ctx.stroke();
        ctx.restore();
      }

      // Hit Circle / Slider Head
      if (now <= obj.time + 200) {
        var headAlpha = now > obj.time ? Math.max(0, 1 - (now - obj.time) / 185) : alpha;
        var headScale = now > obj.time ? 1 + ((now - obj.time) / 185) * (isYugen ? 0.20 : 0.24) : 1;
        var rDraw = radius * headScale;

        ctx.save();
        ctx.globalAlpha = headAlpha;

        if (isYugen) {
          // Iconic Yugen Hit Circle: translucent matte core + soft radial combo tint toward rim + razor-thin crisp white outer ring
          ctx.beginPath();
          ctx.arc(hx, hy, rDraw, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(16, 20, 26, 0.72)";
          ctx.fill();

          // Soft combo-color rim glow inside the ring (Yugen's signature airy flat-matte look)
          ctx.save();
          ctx.globalAlpha = headAlpha * 0.76;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(hx, hy, rDraw * 0.94, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Gentle dark center vignette so thin white numbers pop cleanly
          var yg = ctx.createRadialGradient(hx, hy, rDraw * 0.1, hx, hy, rDraw * 0.95);
          yg.addColorStop(0, "rgba(10, 13, 18, 0.42)");
          yg.addColorStop(0.70, "rgba(10, 13, 18, 0.22)");
          yg.addColorStop(1, "rgba(255, 255, 255, 0.14)");
          ctx.fillStyle = yg;
          ctx.beginPath();
          ctx.arc(hx, hy, rDraw * 0.94, 0, Math.PI * 2);
          ctx.fill();

          // Razor-thin pure white border ring
          ctx.beginPath();
          ctx.arc(hx, hy, rDraw * 0.96, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1.8, radius * 0.095);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
          ctx.stroke();

          // Slender geometric Yugen combo number
          ctx.fillStyle = "#ffffff";
          ctx.font = "400 " + Math.max(12, Math.round(radius * 0.74)) + "px \"MiSansNum\", \"Segoe UI\", sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(obj.comboNum), hx, hy + 0.5);
        } else if (isMinimal) {
          ctx.beginPath();
          ctx.arc(hx, hy, rDraw, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(12, 14, 18, 0.86)";
          ctx.fill();
          ctx.lineWidth = Math.max(2, radius * 0.11);
          ctx.strokeStyle = col;
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          ctx.font = "500 " + Math.max(11, Math.round(radius * 0.72)) + "px \"MiSansNum\", system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(obj.comboNum), hx, hy + 0.5);
        } else {
          // Studio darkroom circle
          ctx.beginPath();
          ctx.arc(hx, hy, rDraw, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();

          var cg = ctx.createRadialGradient(hx - radius * 0.28, hy - radius * 0.28, 1, hx, hy, rDraw);
          cg.addColorStop(0, "rgba(255, 255, 255, 0.28)");
          cg.addColorStop(0.65, "rgba(0, 0, 0, 0)");
          cg.addColorStop(1, "rgba(0, 0, 0, 0.34)");
          ctx.fillStyle = cg;
          ctx.fill();

          ctx.lineWidth = Math.max(2, radius * 0.13);
          ctx.strokeStyle = "#f2f1ed";
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          ctx.font = "600 " + Math.max(11, Math.round(radius * 0.74)) + "px \"MiSansNum\", system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(obj.comboNum), hx, hy + 0.5);
        }

        // Approach Circle
        if (dt > 0) {
          var arFrac = dt / preempt;
          ctx.beginPath();
          ctx.arc(hx, hy, radius * (1 + arFrac * 2.05), 0, Math.PI * 2);
          ctx.strokeStyle = isMinimal ? "rgba(255, 255, 255, 0.82)" : col;
          ctx.globalAlpha = headAlpha * (isYugen ? 0.88 : 0.85);
          ctx.lineWidth = isYugen ? 1.7 : 2.1;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Active Slider Ball + Follow Ring
      if (obj.kind === "slider" && now >= obj.time && now <= obj.endTime) {
        var elapsed = now - obj.time;
        var dur = obj.slideDuration || Math.max(1, obj.endTime - obj.time);
        var slideIndex = Math.floor(elapsed / dur);
        var frac = (elapsed % dur) / dur;
        if (slideIndex % 2 === 1) frac = 1 - frac;
        var bp = pointOnSlider(obj, frac);
        var bx = ox + bp.x * scale, by = oy + bp.y * scale;

        if (isYugen) {
          // Iconic Yugen hollow crisp white slider ball + thin outer follow ring
          ctx.beginPath();
          ctx.arc(bx, by, radius * 1.46, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.44)";
          ctx.lineWidth = 1.4;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(bx, by, radius * 0.88, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(15, 20, 28, 0.45)";
          ctx.fill();
          ctx.lineWidth = Math.max(2, radius * 0.10);
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(bx, by, radius * 0.22, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(bx, by, radius * 1.48, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(242, 241, 237, 0.42)";
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(bx, by, radius * 0.86, 0, Math.PI * 2);
          ctx.fillStyle = "#f2f1ed";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = col;
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    // 3. Auto-Pilot Cursor + Trail (Yugen signature ice-cyan silky trail & white-dot ring!)
    var cur = this._computeAutoCursor(objs, now);
    if (cur.active) {
      var cxScreen = ox + cur.x * scale;
      var cyScreen = oy + cur.y * scale;
      this._trail.push({ x: cxScreen, y: cyScreen });
      var maxTrail = isYugen ? 22 : 14;
      while (this._trail.length > maxTrail) this._trail.shift();

      ctx.save();
      if (isYugen) {
        // Silky continuous cyan Yugen trail
        if (this._trail.length > 1) {
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          for (var yt = 1; yt < this._trail.length; yt++) {
            var pA = this._trail[yt - 1];
            var pB = this._trail[yt];
            var tf = yt / this._trail.length;
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.strokeStyle = "rgba(86, 212, 255, " + (tf * tf * 0.48).toFixed(3) + ")";
            ctx.lineWidth = Math.max(1.5, radius * 0.34 * tf);
            ctx.stroke();
          }
        }
        // Yugen iconic cursor: soft cyan halo + crisp white ring + pinpoint white core dot
        var yR = Math.max(8, radius * (cur.pressing ? 0.36 : 0.31));
        var cgHalo = ctx.createRadialGradient(cxScreen, cyScreen, yR * 0.15, cxScreen, cyScreen, yR * 1.45);
        cgHalo.addColorStop(0, "rgba(255, 255, 255, 0.26)");
        cgHalo.addColorStop(0.55, "rgba(86, 212, 255, 0.28)");
        cgHalo.addColorStop(1, "rgba(86, 212, 255, 0)");
        ctx.fillStyle = cgHalo;
        ctx.beginPath();
        ctx.arc(cxScreen, cyScreen, yR * 1.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cxScreen, cyScreen, yR, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(235, 248, 255, 0.94)";
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cxScreen, cyScreen, Math.max(2.3, yR * 0.24), 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      } else {
        for (var t = 0; t < this._trail.length; t++) {
          var tp = this._trail[t];
          var tf2 = (t + 1) / this._trail.length;
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, Math.max(2, radius * 0.26 * tf2), 0, Math.PI * 2);
          ctx.fillStyle = this.accentCss((tf2 * 0.28).toFixed(3));
          ctx.fill();
        }
        var curR = Math.max(7, radius * (cur.pressing ? 0.34 : 0.30));
        ctx.beginPath();
        ctx.arc(cxScreen, cyScreen, curR, 0, Math.PI * 2);
        ctx.fillStyle = isMinimal ? "rgba(255, 209, 102, 0.94)" : "rgba(242, 241, 237, 0.92)";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isMinimal ? "#ffffff" : this.accentCss("0.95");
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Live Combo Readout (bottom-left)
    if (passedCount > 0) {
      var scCombo = 1 + this._comboPop * 0.1;
      ctx.save();
      ctx.translate(26, H - 28);
      ctx.scale(scCombo, scCombo);
      ctx.font = isYugen
        ? "400 24px \"MiSansNum\", \"Segoe UI\", sans-serif"
        : "600 22px \"QX Serif\", Georgia, serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "rgba(244, 247, 251, 0.88)";
      ctx.fillText(passedCount + "×", 0, 0);
      ctx.restore();
    }
  };

  /* ── osu!taiko Renderer ── */
  QxPlayer.prototype._drawTaiko = function (ctx, W, H, now, bass) {
    var isYugen = this.skin === "yugen";
    var cy = H * 0.52, trackH = 104, hitX = W * 0.22;
    ctx.fillStyle = "rgba(10, 12, 16, 0.90)";
    ctx.fillRect(0, cy - trackH / 2, W, trackH);
    ctx.strokeStyle = "rgba(242, 246, 252, 0.15)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, cy - trackH / 2); ctx.lineTo(W, cy - trackH / 2);
    ctx.moveTo(0, cy + trackH / 2); ctx.lineTo(W, cy + trackH / 2);
    ctx.stroke();

    var pxPerMs = (W - hitX) / 1400;
    var beats = this.map.beatLines || [];
    for (var b = 0; b < beats.length; b++) {
      var dtB = beats[b].time - now;
      if (dtB > 1500) break;
      if (dtB < -150) continue;
      var bx = hitX + dtB * pxPerMs;
      ctx.beginPath();
      ctx.moveTo(bx, cy - trackH / 2 + 2);
      ctx.lineTo(bx, cy + trackH / 2 - 2);
      ctx.strokeStyle = beats[b].isMeasure ? "rgba(242,246,252,0.22)" : "rgba(242,246,252,0.06)";
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(hitX, cy, 24 + bass * 2, 0, Math.PI * 2);
    ctx.strokeStyle = isYugen ? "rgba(255, 255, 255, 0.82)" : "rgba(242, 241, 237, 0.65)";
    ctx.lineWidth = isYugen ? 2 : 2.5;
    ctx.stroke();

    var objs = this.map.hitObjects;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time - now > 1500) break;
      if (o.time - now < -150) continue;
      var nx = hitX + (o.time - now) * pxPerMs;
      var isKat = (o.hitSound & 2) !== 0 || (o.hitSound & 8) !== 0;
      var isBig = (o.hitSound & 4) !== 0;
      var r = isBig ? 25 : 18;
      ctx.beginPath();
      ctx.arc(nx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = isKat ? (isYugen ? "#56d4ff" : "#70b8e8") : (isYugen ? "#ff7498" : "#e8729e");
      ctx.fill();
      ctx.lineWidth = isYugen ? 2 : 2.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }
  };

  /* ── osu!catch Renderer ── */
  QxPlayer.prototype._drawCatch = function (ctx, W, H, now) {
    var padX = W * 0.14;
    var scale = (W - padX * 2) / 512;
    var catchY = H * 0.84;
    var visibleMs = 1100;
    var pxPerMs = catchY / visibleMs;

    ctx.strokeStyle = "rgba(242, 246, 252, 0.18)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(padX, catchY); ctx.lineTo(W - padX, catchY); ctx.stroke();

    var objs = this.map.hitObjects;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time - now > visibleMs) break;
      if (o.time - now < -120) continue;
      var fx = padX + o.x * scale;
      var fy = catchY - (o.time - now) * pxPerMs;
      ctx.beginPath();
      ctx.arc(fx, fy, 13, 0, Math.PI * 2);
      ctx.fillStyle = this._comboColorFor(o);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = this.skin === "yugen" ? 1.7 : 2;
      ctx.stroke();
    }
  };

  root.QxPlayer = QxPlayer;
})(window);
