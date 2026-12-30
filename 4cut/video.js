/* ============================================================
 * video.js — 포토이스트 네컷: 움직이는 네컷 영상 2종 만들기
 * ------------------------------------------------------------
 * ▶ 촬영하는 동안 app.js가 카메라 화면을 사진으로 모아 둔다 (평소 1초 8장,
 *   찰칵 직전 2초는 1초 30장 가까이). 기기 메모리에만 두고 영상 만들 때만 씀.
 * ▶ 컷 영상(cut): 각 칸에 그 컷을 찍기 직전 장면이 슬로모션(0.5배)으로 움직이고,
 *   끝에 사진으로 멈춤. 설정에서 '보통 속도'로 바꿀 수 있음.
 * ▶ 타임랩스(tl): 1컷 프레임 하나에 촬영 시작부터 마지막 컷까지 전체를
 *   4배 이상 빠르게. 사진 찍힌 순간엔 하얗게 번쩍.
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

  // 영상 크기: 긴 쪽 maxEdge px (작은 프레임은 키워서 선명하게, 최대 1.6배)
  function videoScale(opt, maxEdge) {
    const f = Frames.getFrame(opt.frameId);
    const g = Frames.geometry(f, opt.layout, opt.aspect);
    return Math.min(1.6, maxEdge / Math.max(g.W, g.H));
  }
  // 다 쓴 그림 메모리 비우기 (아이폰·아이패드는 그림 메모리가 작아서 바로 비워 줌)
  function free(c) { if (c && c.getContext) { c.width = 0; c.height = 0; } }

  // 실제 시간만큼 그리면서 녹화 (bps: 1초당 화질, 클수록 선명하고 파일이 큼)
  function record(canvas, totalMs, drawAt, onProgress, bps) {
    const mime = pickMime();
    return new Promise((resolve, reject) => {
      let stream, rec;
      try {
        stream = canvas.captureStream(30);
        rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps || 8000000 });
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
  // 시간 t에 맞는 두 장면과 겹치는 정도 (슬로모션을 부드럽게)
  function blendAt(list, t) {
    if (!list.length) return null;
    if (t <= list[0].t) return { a: list[0].img, b: null, f: 0 };
    for (let i = 0; i < list.length - 1; i++) {
      if (t < list[i + 1].t) { const span = list[i + 1].t - list[i].t || 1; return { a: list[i].img, b: list[i + 1].img, f: (t - list[i].t) / span }; }
    }
    return { a: list[list.length - 1].img, b: null, f: 0 };
  }

  /* ---------- 컷 영상 ---------- */
  // d = {frames:[{t,blob}], shotTimes:[ms], slots:[4], offsets:[4], shots:[canvas], slow:true|false,
  //      opt:{frameId,layout,filter,caption,showDate}}
  // 슬로모션(기본): 찍기 직전 1.5초를 0.5배 속도로 3초 동안 / 보통: 직전 3초를 그대로
  async function makeCut(canvas, d, onProgress) {
    const opt = Object.assign({}, d.opt, { layout: d.opt.layout === 'grid' ? 'grid' : 'strip' });
    const L = Frames.layers(opt, videoScale(opt, 1920));
    canvas.width = L.W; canvas.height = L.H;
    const ctx = canvas.getContext('2d');
    const SRC = d.slow === false ? 3000 : 1500, CLIP = 3000, LOOPS = 2, HOLD = 1000, MAXN = 36;
    onProgress && onProgress(0, '장면 준비 중');
    const stills = [], clips = [];
    for (let i = 0; i < 4; i++) {
      const si = d.slots[i], c = L.cells[i];
      stills.push(Frames.cellImage(d.shots[si], c.w, c.h, d.offsets[i], opt.filter));
      const st = d.shotTimes[si];
      const list = st == null ? [] : pick(d.frames, st - SRC, st, MAXN);
      const imgs = [];
      for (const fr of list) {
        try { const b = await decode(fr.blob); imgs.push({ t: fr.t - (st - SRC), img: Frames.cellImage(b, c.w, c.h, d.offsets[i], opt.filter) }); if (b.close) b.close(); } catch (e) {}
        if (imgs.length % 4 === 0) { onProgress && onProgress((i * MAXN + imgs.length) / (4 * MAXN) * 0.3, '장면 준비 중'); await tick(); }
      }
      clips.push(imgs);
    }
    const total = CLIP * LOOPS + HOLD;
    const drawAt = ms => {
      if (ms >= CLIP * LOOPS) { Frames.composeVideoFrame(ctx, L, stills); return; }
      const src = (ms % CLIP) / CLIP * SRC;
      Frames.composeVideoFrame(ctx, L, clips.map((cl, i) => blendAt(cl, src) || stills[i]));
    };
    try {
      return await record(canvas, total, drawAt, f => onProgress && onProgress(0.3 + f * 0.7, '컷 영상 녹화 중'), 8000000);
    } finally { clips.forEach(cl => cl.forEach(x => free(x.img))); stills.forEach(free); }
  }

  /* ---------- 타임랩스 ---------- */
  // 1컷 프레임 하나에 촬영 시작부터 마지막 컷까지 전체를 빠르게. 사진 찍힌 순간엔 하얗게 번쩍.
  async function makeTimelapse(canvas, d, onProgress) {
    if (!d.frames || !d.frames.length) throw new Error('촬영 장면이 없어요');
    const s0 = d.shots[0];
    const opt = Object.assign({}, d.opt, { layout: 'single', aspect: s0 ? s0.width / s0.height : 4 / 3 });
    const L = Frames.layers(opt, videoScale(opt, 1440));
    canvas.width = L.W; canvas.height = L.H;
    const ctx = canvas.getContext('2d');
    const c0 = L.cells[0];
    const HOLD = 1200, SRC_FPS = 15, AHEAD = 10;
    const shots = d.shotTimes.filter(x => x != null);
    const session = Math.max.apply(null, shots) + 100;
    const speed = Math.max(4, session / 15000);   // 길면 더 빠르게 (영상은 15초 안쪽)
    const outDur = session / speed;
    const count = Math.max(1, Math.ceil(outDur / 1000 * SRC_FPS));
    const srcOf = k => nearest(d.frames, k / SRC_FPS * 1000 * speed);
    // 미리 몇 장씩만 준비해 두고(메모리 아끼기), 녹화하면서 뒤따라 준비
    const ready = new Map(); let want = 0, stop = false, prepared = -1, lastFr = null, lastImg = null, shown = null;
    async function prep(k) {
      const fr = srcOf(k);
      if (fr !== lastFr) {
        try { const b = await decode(fr.blob); lastImg = Frames.cellImage(b, c0.w, c0.h, { x: 0, y: 0 }, opt.filter); if (b.close) b.close(); } catch (e) {}
        lastFr = fr;
      }
      ready.set(k, lastImg); prepared = k;
      for (const key of Array.from(ready.keys())) {   // 지나간 장면 비우기
        if (key < want - 1) { const im = ready.get(key); ready.delete(key); if (im !== lastImg && im !== shown && !Array.from(ready.values()).includes(im)) free(im); }
      }
    }
    onProgress && onProgress(0, '장면 준비 중');
    for (let k = 0; k < Math.min(count, AHEAD); k++) { await prep(k); onProgress && onProgress(k / AHEAD * 0.3, '장면 준비 중'); }
    (async () => { while (!stop && prepared < count - 1) { if (prepared >= want + AHEAD) { await new Promise(r => setTimeout(r, 8)); continue; } await prep(prepared + 1); await tick(); } })();
    const flashes = shots.map(t => t / speed);
    // 마지막엔 마지막 컷 사진(고화질)으로 멈춤
    const lastIdx = d.shotTimes.reduce((bi, t, i) => (t != null && (bi < 0 || t > d.shotTimes[bi]) ? i : bi), -1);
    const endImg = lastIdx >= 0 && d.shots[lastIdx] ? Frames.cellImage(d.shots[lastIdx], c0.w, c0.h, { x: 0, y: 0 }, opt.filter) : null;
    const drawAt = ms => {
      const k = Math.min(count - 1, Math.floor(Math.min(ms, outDur) / 1000 * SRC_FPS));
      want = k;
      const im = (ms >= outDur && endImg) ? endImg : (ready.get(k) || shown);
      if (im) shown = im;
      Frames.composeVideoFrame(ctx, L, [im]);
      for (const ft of flashes) {   // 찰칵 순간 하얀 번쩍임
        const dt = ms - ft;
        if (dt >= 0 && dt < 220) { ctx.save(); ctx.globalAlpha = 0.75 * (1 - dt / 220); ctx.fillStyle = '#fff'; ctx.fillRect(c0.x, c0.y, c0.w, c0.h); ctx.restore(); }
      }
    };
    try {
      return await record(canvas, outDur + HOLD, drawAt, f => onProgress && onProgress(0.3 + f * 0.7, '타임랩스 녹화 중'), 9000000);
    } finally {
      stop = true;
      new Set(ready.values()).forEach(free); free(lastImg); free(endImg);
    }
  }

  window.Video = { supported, pickMime, ext, makeCut, makeTimelapse, _pick: pick, _nearest: nearest, _blendAt: blendAt };
})();
