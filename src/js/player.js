/* High-DPI 60fps Canvas beatmap preview player (osu!mania 4K-10K, standard, taiko, catch)
 * + serene ambient rhythm-ring idle stage before a file is dropped.
 */
(function (root) {
  "use strict";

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

  function sampleSlider(obj) {
    if (obj._poly) return obj._poly;
    var pts = obj.points || [{ x: obj.x, y: obj.y }];
    if (pts.length <= 1) {
      obj._poly = pts;
      return pts;
    }
    // Split on red anchors (consecutive duplicate control points)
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

    var poly = [];
    for (var s = 0; s < segs.length; s++) {
      var seg = segs[s];
      if (seg.length === 2 || obj.curveType === "L") {
        for (var k = 0; k < seg.length; k++) poly.push(seg[k]);
      } else {
        var steps = Math.min(28, Math.max(10, seg.length * 5));
        for (var u = 0; u <= steps; u++) {
          poly.push(evalBezier(seg, u / steps));
        }
      }
    }
    // Build cumulative arc lengths for slider ball interpolation
    var lens = [0];
    var total = 0;
    for (var p = 1; p < poly.length; p++) {
      total += Math.hypot(poly[p].x - poly[p - 1].x, poly[p].y - poly[p - 1].y);
      lens.push(total);
    }
    obj._poly = poly;
    obj._lens = lens;
    obj._totalLen = Math.max(1, total);
    return poly;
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

  function lanePalette(keyCount) {
    if (keyCount === 4) return ["#38bdf8", "#ff66aa", "#ff66aa", "#38bdf8"];
    if (keyCount === 5) return ["#38bdf8", "#ff66aa", "#ffe26a", "#ff66aa", "#38bdf8"];
    if (keyCount === 6) return ["#38bdf8", "#ff66aa", "#a78bfa", "#a78bfa", "#ff66aa", "#38bdf8"];
    if (keyCount === 7) return ["#38bdf8", "#ff66aa", "#38bdf8", "#ffe26a", "#38bdf8", "#ff66aa", "#38bdf8"];
    var arr = [];
    for (var i = 0; i < keyCount; i++) {
      var mid = (keyCount - 1) / 2;
      if (keyCount % 2 === 1 && i === mid) arr.push("#ffe26a");
      else arr.push(i % 2 === 0 ? "#38bdf8" : "#ff66aa");
    }
    return arr;
  }

  function QxPlayer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.map = null;
    this.bgImage = null;
    this.scrollSpeed = 22; // Mania scroll speed (higher = faster notes)
    this.timeMs = 0;
    this._idleT = 0;
    this.resize();
  }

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
    if (bgUrl) {
      var img = new Image();
      var self = this;
      img.onload = function () { self.bgImage = img; };
      img.src = bgUrl;
    }
  };

  QxPlayer.prototype.render = function (timeMs) {
    this.timeMs = timeMs || 0;
    this._idleT += 0.016;
    var ctx = this.ctx;
    var W = this.w, H = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Stage background
    this._drawStageBg(ctx, W, H);

    if (!this.map) {
      this._drawIdleStage(ctx, W, H);
      return;
    }

    if (this.map.mode === 3) this._drawMania(ctx, W, H, this.timeMs);
    else if (this.map.mode === 1) this._drawTaiko(ctx, W, H, this.timeMs);
    else if (this.map.mode === 2) this._drawCatch(ctx, W, H, this.timeMs);
    else this._drawStandard(ctx, W, H, this.timeMs);
  };

  QxPlayer.prototype._drawStageBg = function (ctx, W, H) {
    if (this.bgImage) {
      var iw = this.bgImage.width, ih = this.bgImage.height;
      var sc = Math.max(W / iw, H / ih);
      var dw = iw * sc, dh = ih * sc;
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.bgImage, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
    }
    var g = ctx.createRadialGradient(W * 0.5, H * 0.45, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    g.addColorStop(0, "rgba(255, 102, 170, 0.08)");
    g.addColorStop(0.55, "rgba(10, 14, 28, 0.78)");
    g.addColorStop(1, "rgba(5, 7, 15, 0.96)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };

  QxPlayer.prototype._drawIdleStage = function (ctx, W, H) {
    var cx = W / 2, cy = H / 2;
    var t = this._idleT;
    var baseR = Math.min(W, H) * 0.16;

    // Subtle concentric pulsing approach rings
    for (var i = 0; i < 3; i++) {
      var phase = (t * 0.35 + i * 0.333) % 1;
      var r = baseR * (2.25 - phase * 1.25);
      var alpha = Math.sin(phase * Math.PI) * 0.32;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = i % 2 === 0
        ? "rgba(255, 102, 170, " + alpha.toFixed(3) + ")"
        : "rgba(56, 189, 248, " + alpha.toFixed(3) + ")";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Center glowing hit circle emblem
    var cg = ctx.createRadialGradient(cx - baseR * 0.25, cy - baseR * 0.25, 4, cx, cy, baseR);
    cg.addColorStop(0, "rgba(255, 153, 204, 0.32)");
    cg.addColorStop(0.7, "rgba(192, 132, 252, 0.14)");
    cg.addColorStop(1, "rgba(56, 189, 248, 0.04)");
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255, 170, 214, 0.55)";
    ctx.stroke();

    // 4 subtle mania column preview bars rising softly in background
    var laneW = Math.min(44, W * 0.055);
    var totalW = laneW * 4;
    var lx = cx - totalW / 2;
    ctx.save();
    ctx.globalAlpha = 0.16;
    var cols = ["#38bdf8", "#ff66aa", "#ff66aa", "#38bdf8"];
    for (var c = 0; c < 4; c++) {
      var ny = ((t * 110 + c * 95) % (H + 60)) - 30;
      ctx.fillStyle = cols[c];
      ctx.fillRect(lx + c * laneW + 4, ny, laneW - 8, 10);
    }
    ctx.restore();
  };

  QxPlayer.prototype._drawMania = function (ctx, W, H, now) {
    var map = this.map;
    var K = map.keyCount || 4;
    var cols = lanePalette(K);
    var laneW = Math.min(64, Math.max(30, Math.floor((W * 0.52) / K)));
    var stageW = laneW * K;
    var x0 = Math.round((W - stageW) / 2);
    var judgeY = Math.round(H * 0.84);
    var noteH = Math.max(12, Math.round(laneW * 0.26));
    // Visible lookahead window in ms (scrollSpeed 12..36 -> ~1150ms..380ms)
    var visibleMs = Math.max(320, Math.round(13800 / Math.max(10, this.scrollSpeed)));
    var pxPerMs = judgeY / visibleMs;

    // Highway glass backdrop
    ctx.fillStyle = "rgba(6, 9, 18, 0.84)";
    ctx.fillRect(x0, 0, stageW, H);
    ctx.strokeStyle = "rgba(210, 226, 255, 0.18)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + 0.5, 0, stageW - 1, H);

    // Subtle column separators & ambient receptor strip
    for (var c = 0; c < K; c++) {
      var cx = x0 + c * laneW;
      if (c > 0) {
        ctx.beginPath();
        ctx.moveTo(cx + 0.5, 0);
        ctx.lineTo(cx + 0.5, H);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255, 255, 255, 0.03)";
      ctx.fillRect(cx + 2, judgeY, laneW - 4, H - judgeY);
    }

    // Judgement line glow
    var jg = ctx.createLinearGradient(x0, judgeY, x0 + stageW, judgeY);
    jg.addColorStop(0, "rgba(56, 189, 248, 0.85)");
    jg.addColorStop(0.5, "rgba(255, 102, 170, 0.95)");
    jg.addColorStop(1, "rgba(56, 189, 248, 0.85)");
    ctx.fillStyle = jg;
    ctx.fillRect(x0, judgeY - 2, stageW, 4);

    // Track lane hit flash intensity
    var flashes = new Array(K).fill(0);
    var objs = map.hitObjects;
    var minStart = now - 250;
    var maxStart = now + visibleMs + 80;

    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time > maxStart) break;
      if (o.endTime < minStart) continue;

      var lane = o.lane || 0;
      var col = cols[lane % cols.length];
      var nx = x0 + lane * laneW + 4;
      var nw = laneW - 8;
      var headY = judgeY - (o.time - now) * pxPerMs;

      // Receptor flash when note hits judgement line (or while holding LN)
      if (o.kind === "hold" && now >= o.time && now <= o.endTime) {
        flashes[lane] = 1;
      } else if (Math.abs(o.time - now) < 85) {
        flashes[lane] = Math.max(flashes[lane], 1 - Math.abs(o.time - now) / 85);
      }

      if (o.kind === "hold") {
        var tailY = judgeY - (o.endTime - now) * pxPerMs;
        var clampedHead = Math.min(judgeY, headY);
        var clampedTail = Math.max(-20, tailY);
        if (clampedHead > clampedTail) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.fillStyle = col;
          ctx.fillRect(nx + 4, clampedTail, nw - 8, clampedHead - clampedTail);
          ctx.globalAlpha = 0.85;
          ctx.fillRect(nx + 3, clampedTail - 3, nw - 6, 5);
          ctx.restore();
        }
      }

      if (headY <= judgeY + 12 && headY >= -noteH) {
        ctx.save();
        ctx.fillStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.roundRect(nx, headY - noteH, nw, noteH, 4);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
        ctx.fillRect(nx + 4, headY - noteH + 2, nw - 8, 2.5);
        ctx.restore();
      }
    }

    // Receptor flashes + subtle key labels
    var keys4 = ["D", "F", "J", "K"];
    for (var k = 0; k < K; k++) {
      var rx = x0 + k * laneW;
      if (flashes[k] > 0.02) {
        var fg = ctx.createLinearGradient(0, judgeY - 70, 0, judgeY + 24);
        fg.addColorStop(0, "transparent");
        fg.addColorStop(0.75, cols[k % cols.length]);
        fg.addColorStop(1, "transparent");
        ctx.save();
        ctx.globalAlpha = flashes[k] * 0.42;
        ctx.fillStyle = fg;
        ctx.fillRect(rx + 1, judgeY - 70, laneW - 2, 94);
        ctx.restore();
      }
      if (K === 4) {
        ctx.fillStyle = "rgba(226, 234, 255, 0.35)";
        ctx.font = "600 12px ui-monospace, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.fillText(keys4[k], rx + laneW / 2, judgeY + 28);
      }
    }
  };

  QxPlayer.prototype._drawStandard = function (ctx, W, H, now) {
    var map = this.map;
    // Center classic 512x384 osu! playfield with clean margin
    var padX = W * 0.12, padY = H * 0.10;
    var scale = Math.min((W - padX * 2) / 512, (H - padY * 2) / 384);
    var ox = (W - 512 * scale) / 2;
    var oy = (H - 384 * scale) / 2;

    // Subtle playfield frame
    ctx.strokeStyle = "rgba(210, 226, 255, 0.10)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, 512 * scale, 384 * scale);

    var preempt = arToPreempt(map.ar);
    var fadeIn = Math.min(400, preempt * 0.6);
    var radius = (54.4 - 4.48 * map.cs) * scale;
    var objs = map.hitObjects;

    // Collect visible objects, draw back-to-front so earliest note is on top
    var visible = [];
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time - preempt > now) break;
      if (o.endTime + 240 < now) continue;
      visible.push(o);
    }

    for (var v = visible.length - 1; v >= 0; v--) {
      var obj = visible[v];
      var dt = obj.time - now;
      var alpha = 1;
      if (dt > preempt - fadeIn) alpha = Math.max(0, (preempt - dt) / fadeIn);
      else if (now > obj.endTime) alpha = Math.max(0, 1 - (now - obj.endTime) / 220);

      ctx.save();
      ctx.globalAlpha = alpha;

      if (obj.kind === "spinner") {
        var cx = ox + 256 * scale, cy = oy + 192 * scale;
        var prog = Math.max(0, Math.min(1, (now - obj.time) / Math.max(1, obj.endTime - obj.time)));
        var sr = Math.min(W, H) * 0.34 * (1 - prog * 0.65);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(14, sr), 0, Math.PI * 2);
        ctx.strokeStyle = "#ffe26a";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
        continue;
      }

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
          // Outer border + inner body
          ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
          ctx.lineWidth = radius * 2;
          ctx.stroke();
          ctx.strokeStyle = "rgba(15, 20, 36, 0.84)";
          ctx.lineWidth = radius * 1.72;
          ctx.stroke();
          ctx.strokeStyle = obj.comboColor;
          ctx.globalAlpha = alpha * 0.32;
          ctx.lineWidth = radius * 1.56;
          ctx.stroke();
          ctx.globalAlpha = alpha;
        }
      }

      // Hit circle / slider head
      var hx = ox + obj.x * scale, hy = oy + obj.y * scale;
      if (now <= obj.time + 220) {
        var headAlpha = now > obj.time ? Math.max(0, 1 - (now - obj.time) / 200) : alpha;
        var headScale = now > obj.time ? 1 + ((now - obj.time) / 200) * 0.28 : 1;
        ctx.save();
        ctx.globalAlpha = headAlpha;
        ctx.beginPath();
        ctx.arc(hx, hy, radius * headScale, 0, Math.PI * 2);
        ctx.fillStyle = obj.comboColor;
        ctx.shadowColor = obj.comboColor;
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.lineWidth = Math.max(2, radius * 0.13);
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 " + Math.max(11, Math.round(radius * 0.78)) + "px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(obj.comboNum), hx, hy + 1);

        // Approach circle
        if (dt > 0) {
          var arFrac = dt / preempt;
          ctx.beginPath();
          ctx.arc(hx, hy, radius * (1 + arFrac * 2.1), 0, Math.PI * 2);
          ctx.strokeStyle = obj.comboColor;
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Active slider ball
      if (obj.kind === "slider" && now >= obj.time && now <= obj.endTime) {
        var elapsed = now - obj.time;
        var dur = obj.slideDuration || Math.max(1, obj.endTime - obj.time);
        var slideIndex = Math.floor(elapsed / dur);
        var frac = (elapsed % dur) / dur;
        if (slideIndex % 2 === 1) frac = 1 - frac;
        var bp = pointOnSlider(obj, frac);
        var bx = ox + bp.x * scale, by = oy + bp.y * scale;
        ctx.beginPath();
        ctx.arc(bx, by, radius * 0.92, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.shadowColor = obj.comboColor;
        ctx.shadowBlur = 16;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx, by, radius * 1.45, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    }
  };

  QxPlayer.prototype._drawTaiko = function (ctx, W, H, now) {
    var cy = H * 0.52, trackH = 104, hitX = W * 0.22;
    ctx.fillStyle = "rgba(8, 11, 22, 0.85)";
    ctx.fillRect(0, cy - trackH / 2, W, trackH);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.beginPath();
    ctx.moveTo(0, cy - trackH / 2); ctx.lineTo(W, cy - trackH / 2);
    ctx.moveTo(0, cy + trackH / 2); ctx.lineTo(W, cy + trackH / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(hitX, cy, 26, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.lineWidth = 3;
    ctx.stroke();

    var objs = this.map.hitObjects;
    var pxPerMs = (W - hitX) / 1400;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time - now > 1500) break;
      if (o.time - now < -150) continue;
      var nx = hitX + (o.time - now) * pxPerMs;
      var isKat = (o.hitSound & 2) !== 0 || (o.hitSound & 8) !== 0;
      var isBig = (o.hitSound & 4) !== 0;
      var r = isBig ? 26 : 19;
      ctx.beginPath();
      ctx.arc(nx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = isKat ? "#38bdf8" : "#fb7185";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }
  };

  QxPlayer.prototype._drawCatch = function (ctx, W, H, now) {
    var padX = W * 0.14;
    var scale = (W - padX * 2) / 512;
    var catchY = H * 0.84;
    var visibleMs = 1100;
    var pxPerMs = catchY / visibleMs;
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath(); ctx.moveTo(padX, catchY); ctx.lineTo(W - padX, catchY); ctx.stroke();

    var objs = this.map.hitObjects;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.time - now > visibleMs) break;
      if (o.time - now < -120) continue;
      var fx = padX + o.x * scale;
      var fy = catchY - (o.time - now) * pxPerMs;
      ctx.beginPath();
      ctx.arc(fx, fy, 15, 0, Math.PI * 2);
      ctx.fillStyle = o.comboColor || "#ff66aa";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  };

  root.QxPlayer = QxPlayer;
})(window);
