/* ============================================================
 * app.js — 포토이스트 네컷 v1.2.0 (2026-12-30)
 * ------------------------------------------------------------
 * 흐름: 홈 → 촬영(6컷) → 사진 고르기(4칸 자동 채움) → 프레임 고르기 → 완성(저장·공유) → 영상 2종(선택)
 * ▶ 사진은 이 기기 안(IndexedDB, store.js)에만 저장. 서버로 보내지 않음.
 * ▶ 원본 6컷은 저장하지 않고, 완성본 1장 + 작은 미리보기만 저장(용량 절약).
 * ▶ 설정(화면 디자인·타이머 등 작은 값)은 localStorage에 저장.
 * ▶ 주소 끝에 ?demo=1 을 붙이면 카메라 대신 연습용 그림 6장으로 흐름을 시험할 수 있음.
 * ============================================================ */
(function () {
  'use strict';
  const VERSION = '1.2.0';
  const $ = id => document.getElementById(id);
  const DEMO = /[?&]demo=1/.test(location.search);

  /* ---------- 1. 설정 ---------- */
  const SKEY = 'photoist4cut_settings_v1';
  const settings = Object.assign({ theme: 'booth', mirror: true, sound: true, cutSlow: true, timer: 5, fov: 'wide', event: false, facing: 'user', layout: 'strip', frameId: 'black', filter: 'normal' },
    (() => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } })());
  function saveSettings() { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) {} }

  const THEMES = [
    { id: 'booth', name: 'A 블랙 부스', sw: ['#0f0f11', '#ffffff', '#ff4d6d'], meta: '#0f0f11' },
    { id: 'sticker', name: 'B 크림 스티커북', sw: ['#fff8f1', '#ffd6e0', '#6a4bf0'], meta: '#fff8f1' },
    { id: 'retro', name: 'C 레트로 필름', sw: ['#f7f0e3', '#2b2118', '#c7491a'], meta: '#f7f0e3' },
    { id: 'neon', name: 'D 네온 파티', sw: ['#141632', '#ff3d9a', '#3de0ff'], meta: '#141632' }
  ];
  const POSES = ['✌ 브이하고 상큼하게!', '양손으로 볼하트 만들기!', '쉿! 손가락을 입술에', '머리 위에 손으로 고양이 귀', '턱을 들고 쿨한 눈빛', '두 손으로 꽃받침!', '서로 어깨동무!', '깜짝 놀란 표정!', '손가락 하트 콕', '다 같이 점프 준비!'];

  /* ---------- 2. 상태 ---------- */
  const state = {
    shots: [], shotThumbs: [], slots: [0, 1, 2, 3], offsets: [], activeSlot: 0,
    layout: settings.layout, frameId: settings.frameId, filter: settings.filter, cat: '기본', showDate: true, caption: '',
    savedId: null, savedBlob: null, fav: false,
    stream: null, running: false, paused: false, abort: false, wake: null,
    frames: [], shotTimes: [], t0: 0, pausedMs: 0, pauseAt: 0, sampler: null, sampling: false, burst: false,   // 영상용 장면 모으기
    videos: {}, videoBusy: false,
    gallery: [], galFilter: 'all', selectMode: false, selected: new Set(), viewId: null
  };
  function resetOffsets() { state.offsets = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 })); }
  resetOffsets();

  /* ---------- 3. 공통 도구 ---------- */
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let toastTimer = null;
  function toast(msg, ms) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2200); }
  function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)); window.scrollTo(0, 0); }
  function fmtDate(ts) { const d = new Date(ts); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  function fileStamp() { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`; }
  function mb(n) { return n == null ? '?' : (n / 1048576).toFixed(n > 1048576 * 100 ? 0 : 1) + 'MB'; }
  const urls = { home: [], gal: [], view: [], done: [], vid: [] };
  function url(group, blob) { const u = URL.createObjectURL(blob); urls[group].push(u); return u; }
  function freeUrls(group) { urls[group].forEach(u => URL.revokeObjectURL(u)); urls[group] = []; }
  function canvasToBlob(cv, type, q) { return new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('그림 만들기 실패')), type || 'image/jpeg', q || 0.92)); }
  function setSwitch(el, on) { el.setAttribute('aria-checked', on ? 'true' : 'false'); const s = el.querySelector('.switch'); if (s) s.classList.toggle('on', !!on); }

  // 소리 (카운트다운 삑, 셔터 찰칵)
  let actx = null;
  function audio() { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (actx && actx.state === 'suspended') actx.resume(); return actx; }
  function beep(freq, dur, vol) {
    if (!settings.sound) return; const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(); o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(vol || 0.18, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + (dur || 0.15));
    o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (dur || 0.15));
  }
  function shutterSound() { beep(1600, 0.06, 0.25); setTimeout(() => beep(900, 0.08, 0.2), 60); }

  /* ---------- 4. 화면 디자인 ---------- */
  function camFriendSVG(size) {
    return `<svg role="img" aria-label="카메라 친구 찰칵이" width="${size}" height="${size}" viewBox="0 0 120 120"><rect x="14" y="34" width="92" height="66" rx="22" fill="#ffd6e0" stroke="#2b2440" stroke-width="4"/><rect x="40" y="22" width="34" height="18" rx="8" fill="#ffd6e0" stroke="#2b2440" stroke-width="4"/><circle cx="60" cy="67" r="20" fill="#fff" stroke="#2b2440" stroke-width="4"/><circle cx="60" cy="67" r="10" fill="#6a4bf0"/><circle cx="56" cy="63" r="3" fill="#fff"/><circle cx="30" cy="52" r="4" fill="#2b2440"/><circle cx="90" cy="52" r="4" fill="#2b2440"/><ellipse cx="28" cy="62" rx="6" ry="4" fill="#ff9fb6"/><ellipse cx="92" cy="62" rx="6" ry="4" fill="#ff9fb6"/><path d="M52 92q8 6 16 0" fill="none" stroke="#2b2440" stroke-width="4" stroke-linecap="round"/></svg>`;
  }
  function applyTheme() {
    const t = THEMES.find(x => x.id === settings.theme) || THEMES[0];
    document.documentElement.dataset.theme = t.id;
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t.meta;
    $('heroArt').innerHTML = t.id === 'sticker' ? camFriendSVG(110) : '<svg class="ic"><use href="#i-cam"/></svg>';
    const list = $('themeList'); list.innerHTML = '';
    THEMES.forEach(th => {
      const b = document.createElement('button'); b.className = 'theme-card' + (th.id === t.id ? ' on' : ''); b.setAttribute('aria-pressed', th.id === t.id ? 'true' : 'false');
      b.innerHTML = `<span class="sw">${th.sw.map(c => `<i style="background:${c}"></i>`).join('')}</span>${th.name}${th.id === 'booth' ? ' (기본)' : ''}`;
      b.onclick = () => { settings.theme = th.id; saveSettings(); applyTheme(); toast(th.name + '(으)로 바꿨어요'); };
      list.appendChild(b);
    });
  }

  /* ---------- 5. 홈 ---------- */
  async function refreshHome() {
    const ev = settings.event;
    setSwitch($('swEvent'), ev);
    $('eventHint').textContent = ev ? '켜져 있어요. 끄려면 스위치를 2초 꾹 눌러요' : '켜면 갤러리를 숨기고 찍고 공유만 해요';
    $('recentWrap').hidden = ev; $('btnGallery').hidden = ev;
    let list = [];
    try { list = await Store.listPhotos(); } catch (e) { toast('기기 저장소를 열 수 없어요: ' + e.message, 4000); }
    state.gallery = list;
    freeUrls('home');
    const row = $('recentRow'); row.innerHTML = '';
    list.slice(0, 4).forEach(p => {
      const b = document.createElement('button'); b.setAttribute('aria-label', fmtDate(p.created) + ' 사진 보기');
      const img = document.createElement('img'); img.alt = ''; if (p.thumb) img.src = url('home', p.thumb);
      b.appendChild(img); b.onclick = () => openViewer(p.id); row.appendChild(b);
    });
    $('recentEmpty').hidden = list.length > 0;
    $('galleryCount').textContent = list.length;
    // 백업 알림 (사진이 있는데 백업한 적 없거나 7일 넘음)
    let last = null; try { last = await Store.kvGet('lastBackup'); } catch (e) {}
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    const need = list.length > 0 && !ev && (last == null || days >= 7);
    $('backupNote').hidden = !need;
    if (need) $('backupNoteText').textContent = last == null ? '아직 백업하지 않았어요' : `마지막 백업 ${days}일 전`;
    // 아이폰·아이패드 사파리에서 홈 화면에 추가 안 했으면 안내
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    $('installHint').hidden = !(ios && !standalone);
  }

  // 행사 모드: 켜기는 바로, 끄기는 2초 꾹 (손님이 실수로 못 끄게)
  (function eventSwitch() {
    const sw = $('swEvent'); let timer = null;
    sw.addEventListener('click', () => {
      if (!settings.event) { settings.event = true; saveSettings(); refreshHome(); toast('행사 모드를 켰어요. 갤러리가 숨겨져요'); }
      else toast('끄려면 스위치를 2초 꾹 눌러요');
    });
    const start = () => { if (!settings.event) return; timer = setTimeout(() => { settings.event = false; saveSettings(); refreshHome(); toast('행사 모드를 껐어요'); }, 2000); };
    const stop = () => clearTimeout(timer);
    sw.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => sw.addEventListener(e, stop));
    sw.addEventListener('contextmenu', e => e.preventDefault());
  })();

  /* ---------- 6. 카메라 & 촬영 ---------- */
  async function startCamera() {
    stopCamera();
    $('camError').hidden = true;
    const v = $('video');
    v.classList.toggle('mirror', settings.facing === 'user');
    v.classList.toggle('zoom', settings.fov === 'normal');
    if (DEMO) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camError('이 브라우저에서는 카메라를 쓸 수 없어요.\n홈의 "사진 불러와서 만들기"로 만들 수 있어요.'); return false; }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: settings.facing, width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false });
      v.srcObject = state.stream; await v.play().catch(() => {});
      try { if ('wakeLock' in navigator) state.wake = await navigator.wakeLock.request('screen'); } catch (e) {}
      return true;
    } catch (e) {
      camError(e && e.name === 'NotAllowedError'
        ? '카메라 권한이 꺼져 있어요.\n아이폰·아이패드: 설정 → Safari → 카메라 → 허용\n안드로이드: 주소창 왼쪽 자물쇠 → 권한 → 카메라 허용'
        : e && e.name === 'NotFoundError' ? '이 기기에서 카메라를 찾지 못했어요.\n홈의 "사진 불러와서 만들기"로 만들 수 있어요.'
        : '카메라를 켜지 못했어요 (' + (e && e.name || '알 수 없음') + ').\n다른 앱이 카메라를 쓰고 있는지 확인해 주세요.');
      return false;
    }
  }
  function camError(msg) { const el = $('camError'); el.textContent = msg; el.style.whiteSpace = 'pre-line'; el.hidden = false; }
  function stopCamera() {
    if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
    const v = $('video'); if (v) v.srcObject = null;
    if (state.wake) { try { state.wake.release(); } catch (e) {} state.wake = null; }
  }

  function renderShotGrid() {
    const g = $('shotGrid'); g.innerHTML = '';
    for (let i = 0; i < 6; i++) {
      const d = document.createElement('div');
      if (state.shotThumbs[i]) { d.className = 'done'; d.style.backgroundImage = `url(${state.shotThumbs[i]})`; }
      else if (i === state.shots.length && state.running) d.className = 'now';
      g.appendChild(d);
    }
    $('shotCount').textContent = `${Math.min(state.shots.length + (state.running ? 1 : 0), 6)} / 6`;
    document.querySelectorAll('[data-timer]').forEach(b => b.classList.toggle('on', +b.dataset.timer === settings.timer));
    document.querySelectorAll('[data-fov]').forEach(b => b.classList.toggle('on', b.dataset.fov === settings.fov));
    const sh = $('btnShutter'); sh.classList.toggle('running', state.running && !state.paused);
    sh.setAttribute('aria-label', !state.running ? '촬영 시작' : state.paused ? '이어서 찍기' : '잠깐 멈추기');
  }

  // 연습용 그림 (주소에 ?demo=1 일 때)
  function demoShot(i, phase) {
    const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 900; const c = cv.getContext('2d');
    const dx = Math.sin((phase || 0) * 6.28) * 120, dy = Math.cos((phase || 0) * 6.28) * 40;
    const cols = [['#5b6b8c', '#2c3550'], ['#8c6b5b', '#4a3426'], ['#5b8c7a', '#26473d'], ['#8c5b7f', '#472640'], ['#8c875b', '#4a4526'], ['#5b7f8c', '#26404a']][i % 6];
    const g = c.createLinearGradient(0, 0, 1200, 900); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]); c.fillStyle = g; c.fillRect(0, 0, 1200, 900);
    c.fillStyle = 'rgba(255,255,255,.8)'; c.beginPath(); c.arc(420 + dx, 420 + dy, 110, 0, 7); c.fill(); c.beginPath(); c.arc(800 - dx, 400 - dy, 120, 0, 7); c.fill();
    c.fillRect(260 + dx, 600 + dy, 320, 300); c.fillRect(640 - dx, 590 - dy, 330, 310);
    c.fillStyle = '#fff'; c.font = '800 90px sans-serif'; c.fillText('연습 ' + (i + 1), 60, 120);
    return cv;
  }

  // 카메라 화면 한 장을 그림으로 (maxEdge: 긴 쪽 최대 크기)
  function grab(maxEdge) {
    if (DEMO) {
      const d = demoShot(state.shots.length, (vt() % 2000) / 2000);
      if (maxEdge >= 1200) return d;
      const s = maxEdge / 1200, c = document.createElement('canvas'); c.width = maxEdge; c.height = Math.round(900 * s); c.getContext('2d').drawImage(d, 0, 0, c.width, c.height); return c;
    }
    const v = $('video'); const vw = v.videoWidth, vh = v.videoHeight; if (!vw || !vh) return null;
    const crop = settings.fov === 'normal' ? 0.75 : 1;   // 1x = 가운데를 당겨서 찍기
    const sw = vw * crop, sh = vh * crop, sx = (vw - sw) / 2, sy = (vh - sh) / 2;
    const sc = Math.min(1, maxEdge / Math.max(sw, sh));
    const cv = document.createElement('canvas'); cv.width = Math.round(sw * sc); cv.height = Math.round(sh * sc);
    const c = cv.getContext('2d');
    if (settings.facing === 'user' && settings.mirror) { c.translate(cv.width, 0); c.scale(-1, 1); }
    c.drawImage(v, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    return cv;
  }
  function capture() {
    const cv = grab(2000); if (!cv) return false;   // 사진 한 컷: 긴 쪽 2000px
    state.shots.push(cv);
    state.shotThumbs.push(thumbURL(cv));
    state.shotTimes.push(vt());
    return true;
  }

  /* 영상용 장면 모으기: 평소엔 1초 8장(긴 쪽 1120px), 찰칵 직전 2초는 슬로모션용으로
     최대 1초 30장(긴 쪽 1280px). 멈춘 동안은 안 모음. 기기 메모리에만 둠 */
  function vt() { const now = performance.now(); return now - state.t0 - state.pausedMs - (state.paused ? now - state.pauseAt : 0); }
  const MAX_FRAMES = 1500;   // 메모리 보호 (평소 속도로 약 3분 분량)
  function startSampler() {
    stopSampler();
    if (!Video.supported()) return;
    const loop = () => {
      const burst = state.burst;
      state.sampler = setTimeout(loop, burst ? 33 : 125);
      if (state.paused || state.sampling || state.frames.length >= MAX_FRAMES) return;
      const cv = grab(burst ? 1280 : 1120); if (!cv) return;
      const t = vt(); state.sampling = true;
      cv.toBlob(b => { state.sampling = false; if (b) state.frames.push({ t, blob: b }); cv.width = 0; }, 'image/jpeg', burst ? 0.86 : 0.8);
    };
    loop();
  }
  function stopSampler() { if (state.sampler) { clearTimeout(state.sampler); state.sampler = null; } state.burst = false; }
  function thumbURL(cv) { const t = document.createElement('canvas'); const s = 360 / Math.max(cv.width, cv.height); t.width = Math.round(cv.width * s); t.height = Math.round(cv.height * s); t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height); return t.toDataURL('image/jpeg', 0.7); }

  async function countdown(n) {
    const el = $('countdown');
    for (let s = n; s >= 1; s--) {
      while (state.paused && !state.abort) await sleep(150);
      if (state.abort) return false;
      el.textContent = s; beep(s === 1 ? 1100 : 760, 0.12);
      if (s <= 2) state.burst = true;   // 찰칵 직전 2초는 촘촘히 모으기(슬로모션용)
      await sleep(1000);
    }
    el.textContent = '';
    return !state.abort;
  }

  async function runSequence() {
    if (state.running) return;
    state.running = true; state.paused = false; state.abort = false;
    if (!state.shots.length) { state.frames = []; state.shotTimes = []; state.t0 = performance.now(); state.pausedMs = 0; }
    startSampler();
    audio();
    let fails = 0;
    while (state.shots.length < 6) {
      $('poseTip').textContent = POSES[Math.floor(Math.random() * POSES.length)];
      renderShotGrid();
      const ok = await countdown(settings.timer);
      if (!ok) { state.burst = false; break; }
      const shot = capture(); state.burst = false;
      if (!shot) {
        fails++; toast('카메라 화면이 아직 준비되지 않았어요');
        if (fails >= 3) { state.abort = true; toast('카메라가 준비되지 않아 멈췄어요. 닫고 다시 열어 주세요', 3500); break; }
        await sleep(800); continue;
      }
      const f = $('flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
      shutterSound();
      renderShotGrid();
      await sleep(700);
    }
    state.running = false;
    setTimeout(stopSampler, 400);
    renderShotGrid();
    if (!state.abort && state.shots.length >= 6) { stopCamera(); goPick(); }
  }

  async function openShoot() {
    state.shots = []; state.shotThumbs = []; resetOffsets(); state.slots = [0, 1, 2, 3]; state.activeSlot = 0;
    state.frames = []; state.shotTimes = []; stopSampler();
    $('poseTip').textContent = '준비되면 동그란 버튼을 눌러요'; $('countdown').textContent = '';
    show('shoot'); renderShotGrid();
    await startCamera();
  }
  function closeShoot() {
    if (state.shots.length > 0 && !confirm('찍은 사진을 버리고 나갈까요?')) return;
    state.abort = true; state.running = false; stopSampler(); state.frames = []; stopCamera(); show('home'); refreshHome();
  }

  /* ---------- 7. 사진 불러오기 (카메라 없이 만들기) ---------- */
  async function importFiles(files) {
    const list = Array.from(files || []).filter(f => /^image\//.test(f.type)).slice(0, 6);
    if (!list.length) { toast('사진을 골라 주세요'); return; }
    state.shots = []; state.shotThumbs = []; state.frames = []; state.shotTimes = [];
    for (const f of list) {
      try {
        const img = await loadImage(f);
        const sc = Math.min(1, 1600 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        state.shots.push(cv); state.shotThumbs.push(thumbURL(cv));
      } catch (e) { toast('열 수 없는 사진이 있어요'); }
    }
    if (!state.shots.length) return;
    resetOffsets(); state.slots = [0, 1, 2, 3].map(i => i % state.shots.length); state.activeSlot = 0;
    goPick();
  }
  function loadImage(file) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(file); const img = new Image(); img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(u), 1000); }; img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('사진 읽기 실패')); }; img.src = u; });
  }

  /* ---------- 8. 사진 고르기 ---------- */
  function goPick() { show('pick'); renderPick(); }
  function objPos(o) { return `${50 - o.x * 50}% ${50 - o.y * 50}%`; }
  function renderPick() {
    const box = $('slots'); box.innerHTML = '';
    state.slots.forEach((si, i) => {
      const b = document.createElement('button'); b.className = 'slot' + (i === state.activeSlot ? ' active' : '');
      b.setAttribute('aria-label', `${i + 1}번 칸` + (i === state.activeSlot ? ' (선택됨)' : ''));
      const img = document.createElement('img'); img.alt = ''; img.src = state.shotThumbs[si] || ''; img.style.objectPosition = objPos(state.offsets[i]);
      b.appendChild(img); const n = document.createElement('b'); n.textContent = i + 1; b.appendChild(n);
      // 손가락으로 끌어 위치 맞추기
      let sx = 0, sy = 0, ox = 0, oy = 0, moved = false;
      b.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; ox = state.offsets[i].x; oy = state.offsets[i].y; moved = false; b.setPointerCapture(e.pointerId); });
      b.addEventListener('pointermove', e => {
        if (!b.hasPointerCapture(e.pointerId)) return;
        const dx = (e.clientX - sx) / b.clientWidth, dy = (e.clientY - sy) / b.clientHeight;
        if (Math.abs(dx) + Math.abs(dy) > 0.03) moved = true;
        if (!moved) return;
        state.offsets[i] = { x: Math.max(-1, Math.min(1, ox + dx * 2)), y: Math.max(-1, Math.min(1, oy + dy * 2)) };
        img.style.objectPosition = objPos(state.offsets[i]);
      });
      b.addEventListener('pointerup', () => { if (!moved) { state.activeSlot = i; renderPick(); } });
      box.appendChild(b);
    });
    const sh = $('shots'); sh.innerHTML = '';
    state.shotThumbs.forEach((t, si) => {
      const b = document.createElement('button'); b.className = 'shot';
      const used = state.slots.map((x, i) => x === si ? i + 1 : 0).filter(Boolean);
      if (used.length) { b.classList.add('used'); b.dataset.slot = used.join(','); }
      b.setAttribute('aria-label', `${si + 1}번째 사진` + (used.length ? `, ${used.join(',')}번 칸에 들어감` : ''));
      const img = document.createElement('img'); img.alt = ''; img.src = t; b.appendChild(img);
      b.onclick = () => {
        state.slots[state.activeSlot] = si; state.offsets[state.activeSlot] = { x: 0, y: 0 };
        state.activeSlot = (state.activeSlot + 1) % 4; renderPick();
      };
      sh.appendChild(b);
    });
  }

  /* ---------- 9. 프레임 고르기 ---------- */
  const thumbCache = {};
  function frameThumb(id) { if (!thumbCache[id]) thumbCache[id] = Frames.render({ frameId: id, layout: 'strip', showDate: true }, 0.12).toDataURL('image/png'); return thumbCache[id]; }
  function renderOpts(extra) {
    return Object.assign({ layout: state.layout, frameId: state.frameId, filter: state.filter, showDate: state.showDate, caption: state.caption,
      shots: state.slots.map(i => state.shots[i]), offsets: state.offsets }, extra || {});
  }
  let previewTimer = null;
  function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(drawPreview, 60); }
  function drawPreview() { const cv = Frames.render(renderOpts(), 0.5); $('previewImg').src = cv.toDataURL('image/jpeg', 0.85); }
  function goEdit() {
    state.cat = Frames.getFrame(state.frameId).cat;
    show('edit'); renderEditControls(); drawPreview();
  }
  function chipBtn(label, on, fn) { const b = document.createElement('button'); b.className = 'chip' + (on ? ' on' : ''); b.textContent = label; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.onclick = fn; return b; }
  function renderEditControls() {
    const lc = $('layoutChips'); lc.innerHTML = '';
    Frames.LAYOUTS.forEach(l => lc.appendChild(chipBtn(l.name, l.id === state.layout, () => { state.layout = l.id; settings.layout = l.id; saveSettings(); renderEditControls(); schedulePreview(); })));
    const cc = $('catChips'); cc.innerHTML = '';
    Frames.CATS.forEach(c => cc.appendChild(chipBtn(c, c === state.cat, () => { state.cat = c; renderEditControls(); })));
    const fl = $('frameList'); fl.innerHTML = '';
    Frames.FRAMES.filter(f => f.cat === state.cat).forEach(f => {
      const b = document.createElement('button'); b.className = 'frame-btn' + (f.id === state.frameId ? ' on' : ''); b.setAttribute('aria-pressed', f.id === state.frameId ? 'true' : 'false');
      b.innerHTML = `<img alt="" src="${frameThumb(f.id)}"><span>${f.name}</span>`;
      b.onclick = () => { state.frameId = f.id; settings.frameId = f.id; saveSettings(); renderEditControls(); schedulePreview(); };
      fl.appendChild(b);
    });
    const fc = $('filterChips'); fc.innerHTML = '';
    Frames.FILTERS.forEach(f => fc.appendChild(chipBtn(f.name, f.id === state.filter, () => { state.filter = f.id; settings.filter = f.id; saveSettings(); renderEditControls(); schedulePreview(); })));
    setSwitch($('swDate'), state.showDate);
  }

  async function saveResult() {
    const btn = $('btnSave'); btn.disabled = true;
    try {
      const full = Frames.render(renderOpts(), 2);   // 저장 사진은 2배 크기(고화질)
      const blob = await canvasToBlob(full, 'image/jpeg', 0.92);
      const t = document.createElement('canvas'); const s = 360 / full.height; t.width = Math.max(1, Math.round(full.width * s)); t.height = 360;
      t.getContext('2d').drawImage(full, 0, 0, t.width, t.height);
      const thumb = await canvasToBlob(t, 'image/jpeg', 0.8);
      state.savedId = await Store.addPhoto(blob, thumb, { frameId: state.frameId, layout: state.layout });
      state.savedBlob = blob; state.fav = false;
      // 처음 저장할 때 "이 데이터 지우지 말아 줘" 요청
      Store.askPersist();
      freeUrls('done'); $('doneImg').src = url('done', blob);
      $('btnDoneFav').setAttribute('aria-pressed', 'false');
      $('doneMsg').textContent = '이 기기에 저장했어요. 사진 앱에 넣으려면 아래 버튼을 눌러요';
      $('btnReframe').hidden = false;
      state.videos = {}; renderVideoBox();
      show('done');
    } catch (e) {
      toast('저장하지 못했어요: ' + (e && e.name === 'QuotaExceededError' ? '저장 공간이 부족해요. 백업 후 오래된 사진을 지워 주세요' : e.message), 4500);
    } finally { btn.disabled = false; }
  }

  /* ---------- 9-1. 움직이는 네컷 (영상 2종) ---------- */
  const VKIND = { cut: '컷 영상', tl: '타임랩스' };
  function canMakeVideo() { return state.frames.length > 10 && state.shotTimes.length >= 6 && Video.supported(); }
  function renderVideoBox() {
    const box = $('videoBox');
    const hasFrames = state.frames.length > 10 && state.shotTimes.length >= 6;
    box.hidden = !hasFrames;
    if (!hasFrames) return;
    const ok = Video.supported();
    $('btnMakeVideos').hidden = !ok || state.videoBusy || (state.videos.cut && state.videos.tl);
    $('videoHint').textContent = !ok ? '이 브라우저에서는 영상 만들기가 안 돼요. 아이패드·아이폰은 사파리 최신 버전에서 돼요.'
      : (state.videos.cut && state.videos.tl) ? '영상 2개를 이 기기에 저장했어요. 사진 앱에 넣으려면 저장·공유를 눌러요.'
      : '찍을 때 모아 둔 장면으로 슬로모션 컷 영상과 1컷 타임랩스를 만들어요. 30초쯤 걸리니 화면을 켜 둬 주세요.';
    freeUrls('vid');
    const list = $('videoList'); list.innerHTML = '';
    ['cut', 'tl'].forEach(k => {
      const b = state.videos[k]; if (!b) return;
      const item = document.createElement('div'); item.className = 'video-item';
      item.innerHTML = `<b>${VKIND[k]}</b><video playsinline muted loop autoplay controls src="${url('vid', b)}"></video>`;
      const sb = document.createElement('button'); sb.className = 'btn'; sb.innerHTML = '<svg class="ic"><use href="#i-share"/></svg>저장 · 공유';
      sb.onclick = () => shareFiles([{ blob: b, name: `포토이스트네컷_${k === 'cut' ? '컷영상' : '타임랩스'}_${fileStamp()}.${Video.ext(b.type)}` }]);
      item.appendChild(sb); list.appendChild(item);
    });
  }
  async function makeVideos() {
    if (state.videoBusy || !state.savedId || !canMakeVideo()) return;
    state.videoBusy = true; renderVideoBox();
    const prog = $('videoProgress'), txt = $('videoProgText'), cv = $('videoCanvas');
    prog.hidden = false;
    try { if ('wakeLock' in navigator && !state.wake) state.wake = await navigator.wakeLock.request('screen'); } catch (e) {}
    const d = { frames: state.frames, shotTimes: state.shotTimes, slow: settings.cutSlow !== false, slots: state.slots.slice(), offsets: state.offsets.map(o => ({ x: o.x, y: o.y })), shots: state.shots,
      opt: { frameId: state.frameId, layout: state.layout, filter: state.filter, caption: state.caption, showDate: state.showDate } };
    const pid = state.savedId;
    try {
      for (const k of ['cut', 'tl']) {
        if (state.videos[k]) continue;
        const fn = k === 'cut' ? Video.makeCut : Video.makeTimelapse;
        const blob = await fn(cv, d, (p, label) => { txt.textContent = `${VKIND[k]}: ${label} ${Math.round(p * 100)}%`; });
        state.videos[k] = blob;
        await Store.putVideo(pid, k, blob);
        renderVideoBox();
      }
      toast('영상 2개를 만들어 저장했어요');
    } catch (e) {
      toast('영상을 만들지 못했어요: ' + (e && e.name === 'QuotaExceededError' ? '저장 공간이 부족해요' : (e && e.message || e)), 4500);
    } finally {
      state.videoBusy = false; prog.hidden = true;
      if (state.wake) { try { state.wake.release(); } catch (e) {} state.wake = null; }
      renderVideoBox();
    }
  }

  /* ---------- 10. 공유·내려받기 ---------- */
  async function shareFiles(items) {   // items: [{blob, name}]
    const files = items.map(it => new File([it.blob], it.name, { type: it.blob.type || 'image/jpeg' }));
    if (navigator.canShare && navigator.share && navigator.canShare({ files })) {
      try { await navigator.share({ files, title: '포토이스트 네컷' }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    }
    items.forEach((it, i) => setTimeout(() => {
      const a = document.createElement('a'); const u = URL.createObjectURL(it.blob); a.href = u; a.download = it.name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    }, i * 400));
    toast(items.length > 1 ? `${items.length}장을 내려받았어요` : '사진을 내려받았어요');
    return 'download';
  }

  /* ---------- 11. 갤러리 ---------- */
  async function openGallery() {
    if (settings.event) { toast('행사 모드에서는 갤러리를 볼 수 없어요'); return; }
    state.selectMode = false; state.selected.clear();
    show('gallery'); await renderGallery();
  }
  async function renderGallery() {
    try { state.gallery = await Store.listPhotos(); } catch (e) { toast('기기 저장소를 열 수 없어요'); }
    freeUrls('gal');
    const list = state.gallery.filter(p => state.galFilter === 'all' || p.fav);
    $('galTitleCount').textContent = `${state.gallery.length}장`;
    document.querySelectorAll('[data-gf]').forEach(b => b.classList.toggle('on', b.dataset.gf === state.galFilter));
    const g = $('galGrid'); g.innerHTML = '';
    list.forEach(p => {
      const b = document.createElement('button'); b.className = 'gal-item' + (state.selected.has(p.id) ? ' sel' : '');
      b.setAttribute('aria-label', fmtDate(p.created) + (p.fav ? ', 찜' : '') + (state.selectMode ? (state.selected.has(p.id) ? ', 골라짐' : ', 안 골라짐') : ''));
      b.innerHTML = `<img alt="" src="${p.thumb ? url('gal', p.thumb) : ''}">` + (p.fav ? '<span class="fav"><svg class="ic"><use href="#i-star"/></svg></span>' : '') + (p.videos && p.videos.length ? '<span class="vbadge">영상</span>' : '') + (state.selectMode ? '<span class="mark"></span>' : '');
      b.onclick = () => {
        if (state.selectMode) { state.selected.has(p.id) ? state.selected.delete(p.id) : state.selected.add(p.id); renderGallery(); }
        else openViewer(p.id);
      };
      g.appendChild(b);
    });
    $('galEmpty').hidden = list.length > 0;
    $('selBar').hidden = !state.selectMode;
    $('selCount').textContent = `${state.selected.size}장 골랐어요`;
    $('btnSelect').textContent = state.selectMode ? '취소' : '고르기';
  }
  async function openViewer(id) {
    const p = await Store.getPhoto(id); if (!p) { toast('사진을 찾지 못했어요'); return; }
    state.viewId = id; freeUrls('view');
    state.view = { photo: p.image, cut: await Store.getVideo(id, 'cut').catch(() => null), tl: await Store.getVideo(id, 'tl').catch(() => null), cur: 'photo' };
    const tabs = $('viewTabs'); tabs.innerHTML = '';
    if (state.view.cut || state.view.tl) {
      [['photo', '사진'], ['cut', '컷 영상'], ['tl', '타임랩스']].forEach(([k, n]) => { if (k !== 'photo' && !state.view[k]) return; tabs.appendChild(chipBtn(n, k === 'photo', () => showViewKind(k))); });
    }
    showViewKind('photo');
    $('viewDate').textContent = fmtDate(p.created);
    $('btnViewFav').setAttribute('aria-pressed', p.fav ? 'true' : 'false');
    $('btnViewDelete').hidden = settings.event;
    $('viewer').hidden = false;
  }
  function showViewKind(k) {
    state.view.cur = k;
    const img = $('viewImg'), vid = $('viewVid');
    if (k === 'photo') { img.hidden = false; vid.hidden = true; vid.pause(); img.src = url('view', state.view.photo); }
    else { img.hidden = true; vid.hidden = false; vid.src = url('view', state.view[k]); vid.play().catch(() => {}); }
    $('viewTabs').querySelectorAll('.chip').forEach((b, i) => { const on = ['photo', 'cut', 'tl'].filter(x => x === 'photo' || state.view[x])[i] === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function closeViewer() { $('viewer').hidden = true; const v = $('viewVid'); v.pause(); v.removeAttribute('src'); freeUrls('view'); state.viewId = null; state.view = null; }

  /* ---------- 12. 설정·백업 ---------- */
  async function openSettings() {
    applyTheme();
    setSwitch($('swMirror'), settings.mirror); setSwitch($('swSound'), settings.sound); setSwitch($('swCutSlow'), settings.cutSlow !== false);
    $('settings').hidden = false;
    const info = await Store.storageInfo();
    let n = 0, bytes = 0; try { const l = await Store.listPhotos(); n = l.length; l.forEach(p => bytes += p.size || 0); } catch (e) {}
    let vb = { count: 0, bytes: 0 }; try { vb = await Store.videoBytes(); } catch (e) {}
    bytes += vb.bytes;
    $('storageText').textContent = `사진 ${n}장` + (vb.count ? ` · 영상 ${vb.count}개` : '') + ` · 약 ${mb(bytes)}` + (info.quota ? ` (이 기기에서 쓸 수 있는 공간 약 ${mb(info.quota - (info.usage || 0))} 남음)` : '');
    $('persistText').textContent = info.persisted === true ? '이 기기가 사진을 지우지 않고 보관하기로 했어요.' : info.persisted === false ? '기기 공간이 부족하면 브라우저가 지울 수도 있어요. 홈 화면에 추가해서 쓰고 백업해 두세요.' : '';
    let last = null; try { last = await Store.kvGet('lastBackup'); } catch (e) {}
    $('lastBackupText').textContent = last ? '마지막 백업: ' + fmtDate(last) : '아직 백업한 적이 없어요';
  }
  async function doExport() {
    try {
      toast('백업 파일을 만드는 중…', 6000);
      const { blob, count } = await Store.exportBackup();
      if (!count) { toast('백업할 사진이 없어요'); return; }
      const name = `포토이스트네컷_백업_${fileStamp()}.zip`;
      const r = await shareFiles([{ blob, name }]);
      if (r !== 'cancel') { await Store.kvSet('lastBackup', Date.now()); toast(`사진 ${count}장 백업 파일을 만들었어요`); }
      refreshHome(); if (!$('settings').hidden) openSettings();
    } catch (e) { toast('백업하지 못했어요: ' + e.message, 4000); }
  }
  async function doRestore(file) {
    if (!file) return;
    try {
      toast('백업을 불러오는 중…', 6000);
      const r = await Store.importBackup(await file.arrayBuffer());
      toast(`${r.added}장 불러왔어요` + (r.skipped ? ` (이미 있는 ${r.skipped}장은 건너뜀)` : ''), 3500);
      refreshHome(); openSettings();
    } catch (e) { toast(e.message, 4000); }
  }

  /* ---------- 13. 버튼 연결 ---------- */
  $('btnStart').onclick = () => { audio(); openShoot(); };
  $('fileImport').onchange = e => { importFiles(e.target.files); e.target.value = ''; };
  $('btnGallery').onclick = openGallery; $('btnGallery2').onclick = openGallery;
  $('btnSettings').onclick = openSettings; $('btnSetClose').onclick = () => { $('settings').hidden = true; };
  $('settings').addEventListener('click', e => { if (e.target.id === 'settings') $('settings').hidden = true; });
  $('btnBackupNow').onclick = doExport; $('btnExport').onclick = doExport;
  $('fileRestore').onchange = e => { doRestore(e.target.files[0]); e.target.value = ''; };
  $('swMirror').onclick = () => { settings.mirror = !settings.mirror; saveSettings(); setSwitch($('swMirror'), settings.mirror); };
  $('swCutSlow').onclick = () => { settings.cutSlow = settings.cutSlow === false; saveSettings(); setSwitch($('swCutSlow'), settings.cutSlow); };
  $('swSound').onclick = () => { settings.sound = !settings.sound; saveSettings(); setSwitch($('swSound'), settings.sound); if (settings.sound) beep(880, 0.1); };

  $('btnShutter').onclick = () => {
    if (!state.running) {
      if (!DEMO && !state.stream) { toast('카메라가 켜져 있지 않아요. 홈의 "사진 불러와서 만들기"를 써 보세요', 3500); return; }
      runSequence();
    }
    else {
      if (!state.paused) { state.pauseAt = performance.now(); state.paused = true; }
      else { state.pausedMs += performance.now() - state.pauseAt; state.paused = false; }
      renderShotGrid(); toast(state.paused ? '잠깐 멈췄어요' : '이어서 찍어요');
    }
  };
  $('btnShootClose').onclick = closeShoot;
  $('btnFlip').onclick = async () => { if (state.running && !state.paused) return toast('멈춘 뒤에 바꿀 수 있어요'); settings.facing = settings.facing === 'user' ? 'environment' : 'user'; saveSettings(); await startCamera(); };
  document.querySelectorAll('[data-timer]').forEach(b => b.onclick = () => { settings.timer = +b.dataset.timer; saveSettings(); renderShotGrid(); });
  document.querySelectorAll('[data-fov]').forEach(b => b.onclick = () => { settings.fov = b.dataset.fov; saveSettings(); $('video').classList.toggle('zoom', settings.fov === 'normal'); renderShotGrid(); });

  $('btnPickBack').onclick = () => { if (confirm('지금 사진을 버리고 다시 찍을까요?')) openShoot(); };
  $('btnPickNext').onclick = goEdit;
  $('btnEditBack').onclick = () => goPick();
  $('btnSave').onclick = saveResult;
  $('captionInput').oninput = e => { state.caption = e.target.value; schedulePreview(); };
  $('swDate').onclick = () => { state.showDate = !state.showDate; setSwitch($('swDate'), state.showDate); schedulePreview(); };

  $('btnShare').onclick = () => state.savedBlob && shareFiles([{ blob: state.savedBlob, name: `포토이스트네컷_${fileStamp()}.jpg` }]);
  $('btnDoneFav').onclick = async () => { if (!state.savedId) return; state.fav = !state.fav; await Store.setFav(state.savedId, state.fav); $('btnDoneFav').setAttribute('aria-pressed', state.fav ? 'true' : 'false'); toast(state.fav ? '찜했어요' : '찜을 뺐어요'); };
  $('btnAgain').onclick = () => { if (state.videoBusy) return toast('영상을 다 만든 뒤에 눌러 주세요'); openShoot(); };
  $('btnMakeVideos').onclick = makeVideos;
  $('btnReframe').onclick = () => { if (!state.shots.length) return; if (state.videoBusy) return toast('영상을 다 만든 뒤에 눌러 주세요'); goEdit(); toast('다시 저장하면 새 사진으로 하나 더 저장돼요'); };
  $('btnDoneHome').onclick = () => { if (state.videoBusy) return toast('영상을 다 만든 뒤에 나갈 수 있어요'); show('home'); refreshHome(); };

  $('btnGalBack').onclick = () => { show('home'); refreshHome(); };
  $('btnSelect').onclick = () => { state.selectMode = !state.selectMode; state.selected.clear(); renderGallery(); };
  document.querySelectorAll('[data-gf]').forEach(b => b.onclick = () => { state.galFilter = b.dataset.gf; renderGallery(); });
  $('btnSelShare').onclick = async () => {
    if (!state.selected.size) return toast('먼저 사진을 골라 주세요');
    const items = []; let k = 1;
    for (const id of state.selected) { const p = await Store.getPhoto(id); if (p) items.push({ blob: p.image, name: `포토이스트네컷_${fileStamp()}_${k++}.jpg` }); }
    shareFiles(items);
  };
  $('btnSelDelete').onclick = async () => {
    if (!state.selected.size) return toast('먼저 사진을 골라 주세요');
    if (!confirm(`고른 사진 ${state.selected.size}장을 이 기기에서 지울까요? 되돌릴 수 없어요.`)) return;
    for (const id of state.selected) await Store.deletePhoto(id);
    toast(`${state.selected.size}장을 지웠어요`); state.selected.clear(); state.selectMode = false; renderGallery();
  };
  $('btnViewClose').onclick = closeViewer;
  $('btnViewShare').onclick = () => {
    if (!state.view) return; const k = state.view.cur, b = state.view[k]; if (!b) return;
    shareFiles([{ blob: b, name: k === 'photo' ? `포토이스트네컷_${fileStamp()}.jpg` : `포토이스트네컷_${k === 'cut' ? '컷영상' : '타임랩스'}_${fileStamp()}.${Video.ext(b.type)}` }]);
  };
  $('btnViewFav').onclick = async () => { const on = $('btnViewFav').getAttribute('aria-pressed') !== 'true'; await Store.setFav(state.viewId, on); $('btnViewFav').setAttribute('aria-pressed', on ? 'true' : 'false'); toast(on ? '찜했어요' : '찜을 뺐어요'); if ($('gallery').classList.contains('active')) renderGallery(); };
  $('btnViewDelete').onclick = async () => {
    if (!confirm('이 사진을 이 기기에서 지울까요? 되돌릴 수 없어요.')) return;
    await Store.deletePhoto(state.viewId); closeViewer(); toast('지웠어요');
    if (document.getElementById('gallery').classList.contains('active')) renderGallery(); else refreshHome();
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('viewer').hidden) closeViewer(); else if (!$('settings').hidden) $('settings').hidden = true; } });

  /* ---------- 14. 시작 ---------- */
  applyTheme(); refreshHome();
  $('verText').textContent = '포토이스트 네컷 v' + VERSION + (DEMO ? ' (연습 모드)' : '');
  if ('serviceWorker' in navigator && !DEMO) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  // 시험용으로 밖에서 볼 수 있게 (화면 동작에는 영향 없음)
  window.__p4 = { state, settings, VERSION };
})();
