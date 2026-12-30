/* ============================================================
 * video.js — 포토이스트 네컷: 움직이는 네컷 영상 2종 만들기
 * ------------------------------------------------------------
 * ▶ 촬영하는 동안 app.js가 0.1초마다 카메라 화면을 작은 사진으로 모아 둔다
 *   (기기 메모리에만, 촬영이 끝나면 영상 만들 때만 씀, 따로 저장 안 함).
 * ▶ 컷 영상(cut): 각 칸에 그 컷을 찍기 직전 3초 장면이 움직이고, 끝에 사진으로 멈춤.
 * ▶ 타임랩스(tl): 촬영 전체를 4배 이상 빠르게. 모든 칸에 같은 장면이 흐르다가
 *   그 칸의 사진을 찍은 순간부터 그 칸은 사진으로 멈춤 → 마지막엔 완성된 네컷.
 * ▶ 영상은 브라우저의 녹화 기능(MediaRecorder)으로 만든다.
 *   아이폰·아이패드 사파리는 mp4, 크롬 등은 mp4 또는 webm으로 만들어짐.
 *   실제 시간만큼 그려서 녹화하므로 만드는 동안 화면을 켜 둬야 한다.
 * ============================================================ */
(function () {
  'use strict';
  const MIMES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=h264', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  function pickMime() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return null;
    for (const m of MIMES) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {} }
    return null;
  }
  function supported() { return !!pickMime() && typeof HTMLCanvasElement !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream; }
  function ext(type) { return /mp4/.test(type) ? 'mp4' : 'webm'; }

  async function decode(blob) {
    if (window.createImageBitmap) { try { return await createImageBitmap(blob); } catch (e) {} }
    return new Promise((res, rej) => { const u = URL.createObjectURL(blob); const im = new Image(); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('장면 읽기 실패')); }; im.src = u; });
  }
  const tick = () => new Promise(r => setTimeout(r, 0));

  // 영상 크기: 긴 쪽 1440px 이하
  function videoScale(opt) {
    const f = Frames.getFrame(opt.frameId);
    const g = Frames.geometry(f, opt.layout === 'grid' ? 'grid' : 'strip');
    return Math.min(1, 1440 / Math.max(g.W, g.H));
  }

  // 실제 시간만큼 그리면서 녹화
  function record(canvas, totalMs, drawAt, onProgress) {
    const mime = pickMime();
    return new Promise((resolve, reject) => {
      let stream, rec;
      try {
        stream = canvas.captureStream(30);
        rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
      } catch (e) { reject(new Error('이 브라우저에서는 영상 녹화를 시작할 수 없어요')); return; }
      const chunks = [];
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onerror = e => reject((e && e.error) || new Error('녹화 중 오류'));
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: mime.split(';')[0] });
        if (!blob.size) reject(new Error('영상이 비어 있어요')); else resolve(blob);
      };
      rec.onstop = finish;
      drawAt(0);
      rec.start(250);
      const t0 = performance.now();
      const step = () => {
        const el = performance.now() - t0;
        if (el >= totalMs) {
          drawAt(totalMs); onProgress && onProgress(1);
          setTimeout(() => { try { rec.requestData(); } catch (e) {} try { rec.stop(); } catch (e) {} }, 150);
          setTimeout(finish, 3500);   // 일부 사파리에서 '녹화 끝' 신호가 안 오는 문제 대비
          return;
        }
        drawAt(el); onProgress && onProgress(el / totalMs);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  // 시간 구간에 든 장면 고르기 (최대 n장, 고르게)
  function pick(frames, from, to, n) {
    const inR = frames.filter(f => f.t > from && f.t <= to);
    if (inR.length <= n) return inR;
    const out = []; for (let i = 0; i < n; i++) out.push(inR[Math.floor(i * inR.length / n)]); return out;
  }
  function nearest(frames, t) {
    let lo = 0, hi = frames.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (frames[mid].t < t) lo = mid + 1; else hi = mid; }
    if (lo > 0 && Math.abs(frames[lo - 1].t - t) < Math.abs(frames[lo].t - t)) lo--;
    return frames[lo];
  }

  /* ---------- 컷 영상 ---------- */
  // d = {frames:[{t,blob}], shotTimes:[ms], slots:[4], offsets:[4], shots:[canvas], opt:{frameId,layout,filter,caption,showDate}}
  async function makeCut(canvas, d, onProgress) {
    const opt = Object.assign({}, d.opt, { layout: d.opt.layout === 'grid' ? 'grid' : 'strip' });
    const L = Frames.layers(opt, videoScale(opt));
    canvas.width = L.W; canvas.height = L.H;
    const ctx = canvas.getContext('2d');
    const CLIP = 3000, LOOPS = 2, HOLD = 1000;
    onProgress && onProgress(0, '장면 준비 중');
    const stills = [], clips = [];
    for (let i = 0; i < 4; i++) {
      const si = d.slots[i], c = L.cells[i];
      stills.push(Frames.cellImage(d.shots[si], c.w, c.h, d.offsets[i], opt.filter));
      const st = d.shotTimes[si];
      const list = st == null ? [] : pick(d.frames, st - CLIP, st, 30);
      const imgs = [];
      for (const fr of list) {
        try { const b = await decode(fr.blob); imgs.push(Frames.cellImage(b, c.w, c.h, d.offsets[i], opt.filter)); if (b.close) b.close(); } catch (e) {}
        if (imgs.length % 6 === 0) { onProgress && onProgress((i * 30 + imgs.length) / 120 * 0.3, '장면 준비 중'); await tick(); }
      }
      clips.push(imgs);
    }
    const total = CLIP * LOOPS + HOLD;
    const drawAt = ms => {
      if (ms >= CLIP * LOOPS) { Frames.composeVideoFrame(ctx, L, stills); return; }
      const p = (ms % CLIP) / CLIP;
      Frames.composeVideoFrame(ctx, L, clips.map((cl, i) => cl.length ? cl[Math.min(cl.length - 1, Math.floor(p * cl.length))] : stills[i]));
    };
    return record(canvas, total, drawAt, f => onProgress && onProgress(0.3 + f * 0.7, '컷 영상 녹화 중'));
  }

  /* ---------- 타임랩스 ---------- */
  async function makeTimelapse(canvas, d, onProgress) {
    const opt = Object.assign({}, d.opt, { layout: d.opt.layout === 'grid' ? 'grid' : 'strip' });
    const L = Frames.layers(opt, videoScale(opt));
    canvas.width = L.W; canvas.height = L.H;
    const ctx = canvas.getContext('2d');
    const HOLD = 1500, FPS = 15;
    if (!d.frames || !d.frames.length) throw new Error('촬영 장면이 없어요');
    const lastShot = Math.max.apply(null, d.shotTimes.filter(x => x != null));
    const session = lastShot + 300;
    const speed = Math.max(4, session / 12000);   // 길면 더 빠르게 (영상은 12초 안쪽)
    const outDur = session / speed;
    const c0 = L.cells[0];
    onProgress && onProgress(0, '장면 준비 중');
    const stills = L.cells.map((c, i) => Frames.cellImage(d.shots[d.slots[i]], c.w, c.h, d.offsets[i], opt.filter));
    const count = Math.max(1, Math.ceil(outDur / 1000 * FPS));
    const live = [];
    let lastFr = null, lastImg = null;
    for (let k = 0; k < count; k++) {
      const fr = nearest(d.frames, k / FPS * 1000 * speed);
      if (fr === lastFr) { live.push(lastImg); continue; }
      try { const b = await decode(fr.blob); lastImg = Frames.cellImage(b, c0.w, c0.h, { x: 0, y: 0 }, opt.filter); if (b.close) b.close(); } catch (e) {}
      lastFr = fr; live.push(lastImg);
      if (k % 8 === 0) { onProgress && onProgress(k / count * 0.3, '장면 준비 중'); await tick(); }
    }
    const freezeAt = d.slots.map(si => d.shotTimes[si]);
    const drawAt = ms => {
      if (ms >= outDur) { Frames.composeVideoFrame(ctx, L, stills); return; }
      const src = ms * speed;
      const cur = live[Math.min(live.length - 1, Math.floor(ms / 1000 * FPS))];
      Frames.composeVideoFrame(ctx, L, stills.map((s, i) => (freezeAt[i] != null && src >= freezeAt[i]) || !cur ? s : cur));
    };
    return record(canvas, outDur + HOLD, drawAt, f => onProgress && onProgress(0.3 + f * 0.7, '타임랩스 녹화 중'));
  }

  window.Video = { supported, pickMime, ext, makeCut, makeTimelapse, _pick: pick, _nearest: nearest };
})();
