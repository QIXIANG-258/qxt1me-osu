/* Pure-JS .osu beatmap parser, timing/barline builder, density analyzer & AI compliance stamper. */
(function (root) {
  "use strict";

  var AI_HEADER =
    "// AI-GENERATED BEATMAP (OliBomby/Mapperatorinator) — " +
    "STRICTLY FOR PRIVATE PERSONAL OFFLINE PLAY ONLY. " +
    "DO NOT UPLOAD TO OSU! OR ANY PUBLIC PLATFORM.\n";
  var AI_TAGS = ["AI-Generated", "Mapperatorinator", "DO-NOT-UPLOAD", "Private-Play-Only"];

  function parseBeatmap(text, filename) {
    var section = "";
    var general = {};
    var meta = {};
    var diff = {};
    var colours = [];
    var timingPoints = [];
    var hitObjects = [];
    var rawBreaks = [];
    var bgFilename = "";

    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.startsWith("//")) continue;
      if (line.startsWith("[") && line.endsWith("]")) {
        section = line.slice(1, -1);
        continue;
      }
      if (section === "General" || section === "Metadata" || section === "Difficulty") {
        var idx = line.indexOf(":");
        if (idx > 0) {
          var k = line.slice(0, idx).trim();
          var v = line.slice(idx + 1).trim();
          if (section === "General") general[k] = v;
          else if (section === "Metadata") meta[k] = v;
          else diff[k] = parseFloat(v);
        }
      } else if (section === "Events") {
        if (!bgFilename && /^0,0,/.test(line)) {
          var m = line.match(/^0,0,"?([^",]+)"?/);
          if (m && /\.(jpg|jpeg|png|webp)$/i.test(m[1])) bgFilename = m[1];
        } else {
          // Explicit osu! break period: 2,startTime,endTime or Break,startTime,endTime
          var bm = line.match(/^(?:2|Break)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i);
          if (bm) {
            var bs = parseFloat(bm[1]);
            var be = parseFloat(bm[2]);
            if (!isNaN(bs) && !isNaN(be) && be - bs >= 1200) {
              rawBreaks.push({ start: bs, end: be, explicit: true });
            }
          }
        }
      } else if (section === "Colours") {
        var cm = line.match(/^Combo\d+\s*:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (cm) colours.push("rgb(" + cm[1] + "," + cm[2] + "," + cm[3] + ")");
      } else if (section === "TimingPoints") {
        var tp = line.split(",");
        if (tp.length >= 2) {
          var t = parseFloat(tp[0]);
          var beatLen = parseFloat(tp[1]);
          var meter = tp[2] ? Math.max(1, Math.min(12, parseInt(tp[2], 10) || 4)) : 4;
          var uninherited = tp[6] === undefined ? (beatLen > 0 ? 1 : 0) : parseInt(tp[6], 10);
          var effects = tp[7] ? parseInt(tp[7], 10) : 0;
          if (!isNaN(t) && !isNaN(beatLen)) {
            timingPoints.push({
              time: t,
              beatLength: beatLen,
              meter: meter,
              uninherited: uninherited === 1,
              kiai: (effects & 1) === 1
            });
          }
        }
      } else if (section === "HitObjects") {
        var hp = line.split(",");
        if (hp.length >= 5) {
          var x = parseFloat(hp[0]) || 0;
          var y = parseFloat(hp[1]) || 0;
          var time = parseFloat(hp[2]) || 0;
          var type = parseInt(hp[3], 10) || 1;
          var hitSound = parseInt(hp[4], 10) || 0;
          var isSlider = (type & 2) !== 0;
          var newCombo = (type & 4) !== 0;
          var isSpinner = (type & 8) !== 0;
          var isHold = (type & 128) !== 0;

          var obj = {
            x: x, y: y, time: time, endTime: time,
            type: type, hitSound: hitSound,
            kind: isHold ? "hold" : (isSpinner ? "spinner" : (isSlider ? "slider" : "circle")),
            newCombo: newCombo,
            points: null, curveType: "L", slides: 1, pixelLength: 0
          };

          if (isHold && hp[5]) {
            var endMs = parseInt(hp[5].split(":")[0], 10);
            if (!isNaN(endMs) && endMs >= time) obj.endTime = endMs;
          } else if (isSpinner && hp[5]) {
            var spEnd = parseInt(hp[5], 10);
            if (!isNaN(spEnd) && spEnd >= time) obj.endTime = spEnd;
          } else if (isSlider && hp.length >= 8) {
            var curveTokens = hp[5].split("|");
            obj.curveType = curveTokens[0] || "L";
            obj.points = [{ x: x, y: y }];
            for (var c = 1; c < curveTokens.length; c++) {
              var xy = curveTokens[c].split(":");
              if (xy.length === 2) {
                obj.points.push({ x: parseFloat(xy[0]) || x, y: parseFloat(xy[1]) || y });
              }
            }
            obj.slides = Math.max(1, parseInt(hp[6], 10) || 1);
            obj.pixelLength = Math.max(1, parseFloat(hp[7]) || 50);
          }
          hitObjects.push(obj);
        }
      }
    }

    var mode = parseInt(general.Mode, 10) || 0;
    var cs = isNaN(diff.CircleSize) ? 4 : diff.CircleSize;
    var ar = isNaN(diff.ApproachRate) ? (isNaN(diff.OverallDifficulty) ? 8 : diff.OverallDifficulty) : diff.ApproachRate;
    var od = isNaN(diff.OverallDifficulty) ? 8 : diff.OverallDifficulty;
    var hp = isNaN(diff.HPDrainRate) ? 5 : diff.HPDrainRate;
    var sm = isNaN(diff.SliderMultiplier) ? 1.4 : diff.SliderMultiplier;
    var keyCount = mode === 3 ? Math.max(1, Math.min(18, Math.round(cs))) : 4;

    timingPoints.sort(function (a, b) { return a.time - b.time; });
    hitObjects.sort(function (a, b) { return a.time - b.time; });

    var uninh = timingPoints.filter(function (tp) { return tp.uninherited && tp.beatLength > 0; });
    var bpms = uninh.map(function (tp) { return 60000 / tp.beatLength; });

    function timingAt(ms) {
      var beatLen = uninh.length ? uninh[0].beatLength : 500;
      var svMult = 1.0;
      for (var t = 0; t < timingPoints.length; t++) {
        var tp = timingPoints[t];
        if (tp.time > ms + 0.5) break;
        if (tp.uninherited && tp.beatLength > 0) {
          beatLen = tp.beatLength;
          svMult = 1.0;
        } else if (!tp.uninherited && tp.beatLength < 0) {
          svMult = Math.max(0.1, Math.min(10, -100 / tp.beatLength));
        }
      }
      return { beatLen: beatLen, svMult: svMult };
    }

    var comboIdx = 0, comboNum = 1;
    var counts = { circle: 0, slider: 0, spinner: 0, hold: 0 };
    var laneCounts = new Array(keyCount).fill(0);
    // Darkroom acoustic default palette (restrained rose, glacier cyan, muted violet, warm amber)
    var palette = colours.length ? colours : ["#e8729e", "#70b8e8", "#a992ee", "#e2b054"];

    for (var j = 0; j < hitObjects.length; j++) {
      var o = hitObjects[j];
      counts[o.kind] = (counts[o.kind] || 0) + 1;
      if (o.newCombo || j === 0) {
        if (j > 0) comboIdx = (comboIdx + 1) % palette.length;
        comboNum = 1;
      } else {
        comboNum++;
      }
      o.comboColor = palette[comboIdx];
      o.comboNum = comboNum;
      o.comboGroup = comboIdx;

      if (mode === 3) {
        var lane = Math.min(keyCount - 1, Math.max(0, Math.floor((o.x * keyCount) / 512)));
        o.lane = lane;
        laneCounts[lane]++;
      }
      if (o.kind === "slider") {
        var tm = timingAt(o.time);
        var slideDur = (o.pixelLength / (sm * 100 * tm.svMult)) * tm.beatLen;
        o.slideDuration = Math.max(40, slideDur);
        o.endTime = o.time + o.slideDuration * o.slides;
      }
    }

    var lastEnd = hitObjects.length ? hitObjects[hitObjects.length - 1].endTime : 0;
    var firstTime = hitObjects.length ? hitObjects[0].time : 0;
    var activeSec = Math.max(1, (lastEnd - firstTime) / 1000);
    var durationMs = Math.max(lastEnd + 2000, 10000);

    // Build normalized empty / rest segments: intro, mid-song breaks (explicit + auto-detected), outro
    var breaks = [];
    if (hitObjects.length && firstTime >= 2200) {
      breaks.push({
        kind: "intro",
        start: 0,
        end: firstTime,
        skipTo: Math.max(0, firstTime - 950)
      });
    }

    // Collect explicit [Events] breaks & implicit >= 4200ms gaps between consecutive hit objects
    var midBreaks = rawBreaks.slice().sort(function (a, b) { return a.start - b.start; });
    var runningEnd = hitObjects.length ? hitObjects[0].endTime : 0;
    for (var g = 1; g < hitObjects.length; g++) {
      var nextObj = hitObjects[g];
      var gap = nextObj.time - runningEnd;
      if (gap >= 4200) {
        var overlaps = midBreaks.some(function (rb) {
          return rb.start <= nextObj.time && rb.end >= runningEnd;
        });
        if (!overlaps) {
          midBreaks.push({ start: runningEnd + 250, end: nextObj.time - 200, explicit: false });
        }
      }
      if (nextObj.endTime > runningEnd) runningEnd = nextObj.endTime;
    }
    midBreaks.sort(function (a, b) { return a.start - b.start; });

    for (var mb = 0; mb < midBreaks.length; mb++) {
      var br = midBreaks[mb];
      // Find first object starting on or after br.start so skipTo lands cleanly ~950ms before it
      var nextNoteMs = br.end;
      for (var k = 0; k < hitObjects.length; k++) {
        if (hitObjects[k].time >= br.start + 400) {
          nextNoteMs = hitObjects[k].time;
          break;
        }
      }
      var skipTarget = Math.max(br.start + 200, nextNoteMs - 950);
      if (nextNoteMs - br.start >= 2200 && skipTarget > br.start + 300) {
        breaks.push({
          kind: "break",
          start: br.start,
          end: nextNoteMs,
          skipTo: skipTarget,
          explicit: !!br.explicit
        });
      }
    }

    if (hitObjects.length && durationMs - lastEnd >= 2500) {
      breaks.push({
        kind: "outro",
        start: lastEnd + 500,
        end: durationMs,
        skipTo: 0
      });
    }

    // Precompute BPM measure & beat grid lines for Mania / Taiko visual rhythm
    var beatLines = [];
    if (uninh.length) {
      for (var u = 0; u < uninh.length; u++) {
        var curTp = uninh[u];
        var nextTime = (u + 1 < uninh.length) ? uninh[u + 1].time : durationMs;
        var bLen = Math.max(120, Math.min(3000, curTp.beatLength));
        var meter = curTp.meter || 4;
        var bIdx = 0;
        var bt = curTp.time;
        // Backfill a few pre-offset beats if timing point starts > 0
        if (u === 0 && bt > 0) {
          while (bt - bLen >= 0) { bt -= bLen; bIdx--; }
        }
        var guard = 0;
        while (bt < nextTime - 1 && guard < 4000) {
          if (bt >= 0) {
            var mod = ((bIdx % meter) + meter) % meter;
            beatLines.push({ time: bt, isMeasure: mod === 0 });
          }
          bt += bLen;
          bIdx++;
          guard++;
        }
      }
    }

    // 140-bin density curve & peak-to-average difficulty spike analysis
    var bins = 140;
    var binSec = durationMs / 1000 / bins;
    var density = new Array(bins).fill(0);
    for (var d = 0; d < hitObjects.length; d++) {
      var b = Math.min(bins - 1, Math.max(0, Math.floor((hitObjects[d].time / durationMs) * bins)));
      density[b] += 1 / Math.max(0.25, binSec);
    }
    var smooth = new Array(bins);
    var peakNps = 0;
    for (var s = 0; s < bins; s++) {
      var v = (density[Math.max(0, s - 1)] * 0.25 + density[s] * 0.5 + density[Math.min(bins - 1, s + 1)] * 0.25);
      smooth[s] = v;
      if (v > peakNps) peakNps = v;
    }
    var avgNps = hitObjects.length / activeSec;
    var spikeRatio = avgNps > 0 ? peakNps / avgNps : 1;

    var minBpm = bpms.length ? Math.min.apply(null, bpms) : 0;
    var maxBpm = bpms.length ? Math.max.apply(null, bpms) : 0;
    var hasAiStamp = /DO-NOT-UPLOAD|AI-Generated|\[AI/i.test(text);

    return {
      filename: filename || "beatmap.osu",
      rawText: text,
      mode: mode,
      modeName: ["osu!standard", "osu!taiko", "osu!catch", "osu!mania"][mode] || ("Mode " + mode),
      keyCount: keyCount,
      audioFilename: general.AudioFilename || "",
      previewTime: parseInt(general.PreviewTime, 10) || 0,
      bgFilename: bgFilename,
      title: meta.TitleUnicode || meta.Title || filename || "Untitled",
      titleAscii: meta.Title || filename || "Untitled",
      artist: meta.ArtistUnicode || meta.Artist || "Unknown Artist",
      creator: meta.Creator || "Unknown",
      version: meta.Version || "Normal",
      tags: meta.Tags || "",
      cs: cs, ar: ar, od: od, hp: hp, sm: sm,
      minBpm: minBpm, maxBpm: maxBpm,
      timingPoints: timingPoints,
      beatLines: beatLines,
      uninheritedCount: uninh.length,
      svCount: timingPoints.length - uninh.length,
      hitObjects: hitObjects,
      counts: counts,
      laneCounts: laneCounts,
      firstTime: firstTime,
      lastEnd: lastEnd,
      breaks: breaks,
      durationMs: durationMs,
      density: smooth,
      avgNps: avgNps,
      peakNps: peakNps,
      spikeRatio: spikeRatio,
      hasAiStamp: hasAiStamp
    };
  }

  function stampOsuText(text) {
    var lines = text.split(/\r?\n/);
    var hasHeader = /DO NOT UPLOAD/i.test(lines.slice(0, 5).join("\n"));
    if (!hasHeader) {
      if (lines.length && lines[0].replace(/^\ufeff/, "").startsWith("osu file format")) {
        lines.splice(1, 0, AI_HEADER.trim());
      } else {
        lines.unshift(AI_HEADER.trim());
      }
    }
    var out = [];
    var hasTags = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (ln.startsWith("Version:")) {
        var v = ln.slice(8).trim();
        out.push("Version:" + (/\[AI/i.test(v) ? v : (v + " [AI - Private Only]")));
      } else if (ln.startsWith("Creator:")) {
        var c = ln.slice(8).trim() || "Mapperatorinator";
        out.push("Creator:" + (/AI/i.test(c) ? c : (c + " (AI - Private Only)")));
      } else if (ln.startsWith("Tags:")) {
        hasTags = true;
        var existing = ln.slice(5).trim().split(/\s+/).filter(Boolean);
        for (var t = 0; t < AI_TAGS.length; t++) {
          if (existing.indexOf(AI_TAGS[t]) < 0) existing.push(AI_TAGS[t]);
        }
        out.push("Tags:" + existing.join(" "));
      } else {
        out.push(ln);
      }
    }
    if (!hasTags) {
      var mIdx = out.indexOf("[Metadata]");
      if (mIdx >= 0) out.splice(mIdx + 1, 0, "Tags:" + AI_TAGS.join(" "));
      else out.push("Tags:" + AI_TAGS.join(" "));
    }
    return out.join("\r\n");
  }

  root.QxOsu = { parseBeatmap: parseBeatmap, stampOsuText: stampOsuText };
})(window);
