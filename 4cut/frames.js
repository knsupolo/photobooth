/* ============================================================
 * frames.js — 포토이스트 네컷: 레이아웃 3종 + 프레임 24종 + 합성기
 * ------------------------------------------------------------
 * ▶ 프레임은 그림 파일이 아니라 "코드로 그린다".
 *   (앱 용량이 작고, 인터넷 없이도 그대로 그려짐)
 * ▶ 캐릭터는 모두 이 앱에서 직접 만든 그림(곰돌이·토끼·찰칵이).
 * ▶ 새 프레임을 넣으려면 아래 FRAMES 목록에 한 줄 추가하면 된다.
 *     id: 영문 고유 이름 / cat: 범주 / name: 화면 이름
 *     bg: 바탕색(또는 bgDraw 함수) / text: 글자색 / brand: 기본 문구
 *     top·bottom·side: 여백(px) / deco: 장식 그리는 함수
 * ============================================================ */
(function () {
  'use strict';
  const FONT = "'Noto Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif";
  const SERIF = "'Gowun Batang','Nanum Myeongjo','AppleMyungjo',serif";

  // 사진 필터 6종 (밝기·대비·채도 %, 따뜻함)
  const FILTERS = [
    { id: 'normal', name: '원본', b: 100, c: 100, s: 100, w: 0 },
    { id: 'bright', name: '뽀샤시', b: 110, c: 95, s: 105, w: 0 },
    { id: 'radiant', name: '화사한', b: 112, c: 106, s: 118, w: 0 },
    { id: 'warm', name: '따뜻한', b: 106, c: 100, s: 110, w: 14 },
    { id: 'mood', name: '감성', b: 98, c: 110, s: 88, w: 4 },
    { id: 'mono', name: '흑백', b: 102, c: 120, s: 0, w: 0 }
  ];

  const LAYOUTS = [
    { id: 'strip', name: '세로 4컷' },
    { id: 'grid', name: '2x2' },
    { id: 'double', name: '두 줄 인쇄' }
  ];

  const CATS = ['기본', '감성', '계절', '캐릭터', '학교', '가족', '스포츠'];

  /* ---------- 장식용 작은 그림들 ---------- */
  function circle(ctx, x, y, r, color) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
  function flower(ctx, x, y, r, petal, mid) {
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 - Math.PI / 2; circle(ctx, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.45, petal); }
    circle(ctx, x, y, r * 0.3, mid);
  }
  function star(ctx, x, y, r, color) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r; const a = i * Math.PI / 5 - Math.PI / 2; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  function heart(ctx, x, y, r, color) {
    ctx.beginPath(); ctx.moveTo(x, y + r * 0.9);
    ctx.bezierCurveTo(x - r * 1.4, y - r * 0.1, x - r * 0.6, y - r * 1.1, x, y - r * 0.35);
    ctx.bezierCurveTo(x + r * 0.6, y - r * 1.1, x + r * 1.4, y - r * 0.1, x, y + r * 0.9);
    ctx.fillStyle = color; ctx.fill();
  }
  function snowflake(ctx, x, y, r, color) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.14); ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3; const ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      const mx = x + Math.cos(a) * r * 0.6, my = y + Math.sin(a) * r * 0.6;
      [a + 0.6, a - 0.6].forEach(b => { ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + Math.cos(b) * r * 0.3, my + Math.sin(b) * r * 0.3); ctx.stroke(); });
    }
    ctx.restore();
  }
  function leaf(ctx, x, y, r, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.9, 0, 0, r); ctx.quadraticCurveTo(-r * 0.9, 0, 0, -r);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.lineTo(0, r * 0.8); ctx.stroke();
    ctx.restore();
  }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
  function ears(G, outer, inner) {
    const { ctx, W } = G; const r = 56;
    [[W * 0.2, 58], [W * 0.8, 58]].forEach(([x, y]) => { circle(G.ctx, x, y, r, outer); circle(ctx, x, y, r * 0.55, inner); });
  }
  function bunnyEars(G, outer, inner) {
    const { ctx, W } = G;
    [[W * 0.3, -0.18], [W * 0.7, 0.18]].forEach(([x, rot]) => {
      ctx.save(); ctx.translate(x, 92); ctx.rotate(rot);
      ctx.beginPath(); ctx.ellipse(0, -40, 34, 78, 0, 0, Math.PI * 2); ctx.fillStyle = outer; ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -36, 16, 56, 0, 0, Math.PI * 2); ctx.fillStyle = inner; ctx.fill();
      ctx.restore();
    });
  }
  // 찰칵이(카메라 친구) 얼굴 — 직접 그린 캐릭터
  function camFriend(ctx, x, y, s, body, line) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s / 120, s / 120); ctx.lineWidth = 5; ctx.strokeStyle = line;
    rr(ctx, 14, 34, 92, 66, 22); ctx.fillStyle = body; ctx.fill(); ctx.stroke();
    rr(ctx, 40, 20, 34, 18, 8); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(60, 67, 20, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
    circle(ctx, 60, 67, 10, line); circle(ctx, 56, 63, 3, '#fff');
    circle(ctx, 30, 52, 4.5, line); circle(ctx, 90, 52, 4.5, line);
    ctx.beginPath(); ctx.ellipse(28, 63, 7, 4.5, 0, 0, Math.PI * 2); ctx.fillStyle = '#ff9fb6'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(92, 63, 7, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function ball(ctx, x, y, r) {
    circle(ctx, x, y, r, '#f28b2c'); ctx.save(); ctx.strokeStyle = '#3b2414'; ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
    ctx.beginPath(); ctx.arc(x - r * 1.25, y, r * 0.95, -0.8, 0.8); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + r * 1.25, y, r * 0.95, Math.PI - 0.8, Math.PI + 0.8); ctx.stroke();
    ctx.restore();
  }
  function cake(ctx, x, y, s) {
    ctx.save(); ctx.translate(x, y);
    rr(ctx, -s, -s * 0.3, s * 2, s * 1.1, s * 0.2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.fillStyle = '#ff9fb6'; rr(ctx, -s, -s * 0.3, s * 2, s * 0.35, s * 0.2); ctx.fill();
    ctx.fillStyle = '#7cc6ff'; ctx.fillRect(-s * 0.08, -s * 0.85, s * 0.16, s * 0.55);
    ctx.beginPath(); ctx.ellipse(0, -s * 0.98, s * 0.12, s * 0.2, 0, 0, Math.PI * 2); ctx.fillStyle = '#ffb02e'; ctx.fill();
    ctx.restore();
  }
  function plane(ctx, x, y, s, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35); ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s, -s * 0.12); ctx.lineTo(s * 1.1, 0); ctx.lineTo(s, s * 0.12); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-s * 0.1, 0); ctx.lineTo(-s * 0.5, -s * 0.8); ctx.lineTo(-s * 0.25, -s * 0.8); ctx.lineTo(s * 0.35, 0); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-s * 0.1, 0); ctx.lineTo(-s * 0.5, s * 0.8); ctx.lineTo(-s * 0.25, s * 0.8); ctx.lineTo(s * 0.35, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function gradCap(ctx, x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#1e1b4b';
    ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(0, -s * 0.45); ctx.lineTo(s, 0); ctx.lineTo(0, s * 0.45); ctx.closePath(); ctx.fill();
    ctx.fillRect(-s * 0.5, s * 0.1, s, s * 0.45);
    ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = Math.max(2, s * 0.06); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 0.8, s * 0.2); ctx.lineTo(s * 0.8, s * 0.7); ctx.stroke();
    ctx.restore();
  }
  function mountain(ctx, x, y, w, h) {
    ctx.save(); ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w * 0.35, y); ctx.lineTo(x + w * 0.55, y + h * 0.4); ctx.lineTo(x + w * 0.72, y + h * 0.15); ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---------- 프레임 24종 ---------- */
  // G = {ctx, W, H, cells, text}  (장식 함수가 받는 값)
  const FRAMES = [
    // 기본 4
    { id: 'black', cat: '기본', name: '클래식 블랙', bg: '#111111', text: '#ffffff', brand: 'PHOTOIST' },
    { id: 'white', cat: '기본', name: '퓨어 화이트', bg: '#ffffff', text: '#111111', brand: 'PHOTOIST' },
    { id: 'pink', cat: '기본', name: '파스텔 핑크', bg: '#ffd6e0', text: '#7a3550', brand: 'PHOTOIST', radius: 18 },
    { id: 'sunset', cat: '기본', name: '노을빛', text: '#ffffff', brand: 'GOLDEN HOUR',
      bgDraw(G) { const g = G.ctx.createLinearGradient(0, 0, 0, G.H); g.addColorStop(0, '#ff9a8b'); g.addColorStop(0.55, '#ff6a88'); g.addColorStop(1, '#ff99ac'); G.ctx.fillStyle = g; G.ctx.fillRect(0, 0, G.W, G.H); } },
    // 감성 4
    { id: 'film', cat: '감성', name: '필름 스트립', bg: '#1d1a17', text: '#f0d9b5', brand: 'FILM 400', side: 74,
      deco(G) { const { ctx, H, W } = G; ctx.fillStyle = '#f3efe6'; for (let y = 24; y < H - 30; y += 52) { rr(ctx, 22, y, 30, 34, 6); ctx.fill(); rr(ctx, W - 52, y, 30, 34, 6); ctx.fill(); } } },
    { id: 'polaroid', cat: '감성', name: '폴라로이드', bg: '#fbfaf7', text: '#3b3b3b', brand: '오늘의 우리', bottom: 250, serif: true },
    { id: 'gingham', cat: '감성', name: '깅엄 체크', text: '#b23a48', brand: 'PICNIC DAY', textBox: '#ffffff',
      bgDraw(G) { const { ctx, W, H } = G; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = 'rgba(232,90,110,.28)'; for (let x = 0; x < W; x += 56) ctx.fillRect(x, 0, 28, H); for (let y = 0; y < H; y += 56) ctx.fillRect(0, y, W, 28); } },
    { id: 'night', cat: '감성', name: '별빛 밤하늘', bg: '#141632', text: '#fff6c9', brand: 'STARRY NIGHT',
      deco(G) { const { ctx, W, H } = G; let s = 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280; for (let i = 0; i < 40; i++) { const x = rnd() * W, y = rnd() * H; if (G.inCell(x, y)) continue; star(ctx, x, y, 4 + rnd() * 9, i % 3 ? '#fff6c9' : '#9bb7ff'); } } },
    // 계절 4
    { id: 'spring', cat: '계절', name: '봄 벚꽃', bg: '#ffe0ea', text: '#a33a5f', brand: 'SPRING DAY', radius: 14,
      deco(G) { const { ctx, W, H } = G; [[30, 34, 34], [W - 34, 120, 26], [36, H * 0.55, 22], [W - 30, H - 210, 32], [80, H - 60, 24], [W - 90, H - 50, 20]].forEach(([x, y, r]) => flower(ctx, x, y, r, '#ff8fb1', '#ffe27a')); } },
    { id: 'summer', cat: '계절', name: '여름 바다', text: '#ffffff', brand: 'SUMMER SEA', radius: 14,
      bgDraw(G) { const { ctx, W, H } = G; const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#5ec8f2'); g.addColorStop(1, '#2a7fd4'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); },
      deco(G) { const { ctx, W, H } = G; ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 6; for (let k = 0; k < 2; k++) { ctx.beginPath(); for (let x = 0; x <= W; x += 10) ctx.lineTo(x, H - 30 - k * 22 + Math.sin(x / 30) * 8); ctx.stroke(); } circle(ctx, W - 50, 34, 22, '#ffe27a'); } },
    { id: 'autumn', cat: '계절', name: '가을 단풍', bg: '#f6e3c8', text: '#8a3b12', brand: 'AUTUMN',
      deco(G) { const { ctx, W, H } = G; [[30, 30, '#e2552e', 0.5], [W - 30, 60, '#f0a030', -0.6], [W - 26, H * 0.5, '#c2411d', 0.9], [28, H - 140, '#e88a2a', -0.3], [W - 60, H - 40, '#d24a1f', 0.4]].forEach(([x, y, c, r]) => leaf(ctx, x, y, 26, c, r)); } },
    { id: 'winter', cat: '계절', name: '겨울 눈송이', bg: '#8fb8ff', text: '#ffffff', brand: 'WINTER',
      deco(G) { const { ctx, W, H } = G; [[28, 28, 22], [W - 30, 90, 18], [30, H * 0.45, 16], [W - 28, H * 0.7, 22], [60, H - 50, 18], [W - 70, H - 40, 14]].forEach(([x, y, r]) => snowflake(ctx, x, y, r, '#ffffff')); } },
    // 캐릭터 3 (직접 그린 그림)
    { id: 'bear', cat: '캐릭터', name: '곰돌이', bg: '#c99468', text: '#3b2414', brand: '곰돌이 네컷', top: 120, radius: 16,
      deco(G) { ears(G, '#a8754f', '#e8c9a8'); const { ctx, W } = G; circle(ctx, W / 2 - 30, 70, 7, '#3b2414'); circle(ctx, W / 2 + 30, 70, 7, '#3b2414'); ctx.beginPath(); ctx.ellipse(W / 2, 92, 20, 13, 0, 0, Math.PI * 2); ctx.fillStyle = '#e8c9a8'; ctx.fill(); circle(ctx, W / 2, 88, 6, '#3b2414'); } },
    { id: 'bunny', cat: '캐릭터', name: '토끼', bg: '#fff4f7', text: '#c2567a', brand: '토끼 네컷', top: 150, radius: 16,
      deco(G) { bunnyEars(G, '#ffffff', '#ffc2d4'); const { ctx, W } = G; ctx.strokeStyle = '#f2c5d3'; ctx.lineWidth = 4; rr(ctx, 4, 4, W - 8, G.H - 8, 24); ctx.stroke(); circle(ctx, W / 2 - 26, 126, 6, '#3b2a33'); circle(ctx, W / 2 + 26, 126, 6, '#3b2a33'); heart(ctx, W / 2, 132, 7, '#ff8fb1'); } },
    { id: 'camfriend', cat: '캐릭터', name: '찰칵이', bg: '#e6dcff', text: '#4b2fb3', brand: '찰칵이랑 찰칵', radius: 16,
      deco(G) { const { ctx, W, H } = G; camFriend(ctx, 14, H - 150, 110, '#ffd6e0', '#2b2440'); [[W - 40, H - 120], [W - 80, H - 60]].forEach(([x, y]) => star(ctx, x, y, 14, '#ffd54a')); } },
    // 학교 4
    { id: 'sportsday', cat: '학교', name: '체육대회', bg: '#2f9e4f', text: '#ffffff', brand: '우리 반 체육대회',
      deco(G) { const { ctx, W, H } = G; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 5; ctx.setLineDash([18, 14]); [14, W - 14].forEach(x => { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }); ctx.setLineDash([]); ['#ff5a5a', '#ffd54a', '#4aa8ff', '#ffffff'].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(40 + i * 46, 0); ctx.lineTo(80 + i * 46, 0); ctx.lineTo(60 + i * 46, 30); ctx.closePath(); ctx.fill(); }); } },
    { id: 'graduation', cat: '학교', name: '졸업', bg: '#1e1b4b', text: '#ffd54a', brand: 'GRADUATION',
      deco(G) { const { ctx, W, H } = G; ctx.save(); ctx.fillStyle = '#ffffff'; gradCap(ctx, W - 70, H - 70, 44); ctx.restore(); circle(ctx, W - 70, H - 85, 2, '#ffd54a'); [[40, 30], [W - 40, 30], [36, H - 60]].forEach(([x, y]) => star(ctx, x, y, 12, '#ffd54a')); } },
    { id: 'classroom', cat: '학교', name: '우리반', bg: '#3c5a46', text: '#ffffff', brand: '우리반 추억', chalk: true,
      deco(G) { const { ctx, W, H } = G; ctx.strokeStyle = '#a8754f'; ctx.lineWidth = 16; ctx.strokeRect(8, 8, W - 16, H - 16); ctx.fillStyle = '#ffffff'; ctx.fillRect(W - 120, H - 34, 60, 10); ctx.fillStyle = '#ffd54a'; ctx.fillRect(W - 180, H - 34, 44, 10); } },
    { id: 'festival', cat: '학교', name: '학교 축제', bg: '#2b1f50', text: '#ffffff', brand: 'SCHOOL FESTIVAL',
      deco(G) { const { ctx, W } = G; const cols = ['#ff3d9a', '#3de0ff', '#fff15c', '#9b8cff']; for (let i = 0; i < 12; i++) { const x = i * (W / 11); ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.moveTo(x - 22, 0); ctx.lineTo(x + 22, 0); ctx.lineTo(x, 34); ctx.closePath(); ctx.fill(); } } },
    // 가족 3
    { id: 'birthday', cat: '가족', name: '생일', bg: '#fff1a8', text: '#b5543a', brand: 'HAPPY BIRTHDAY',
      deco(G) { const { ctx, W, H } = G; cake(ctx, 70, H - 70, 40); [[W - 40, 40, '#ff8fb1'], [36, 40, '#7cc6ff'], [W - 50, H - 90, '#9b8cff']].forEach(([x, y, c]) => { ctx.beginPath(); ctx.ellipse(x, y, 18, 23, 0, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill(); }); } },
    { id: 'trip', cat: '가족', name: '가족 여행', bg: '#e7f3ff', text: '#1f5fa8', brand: 'FAMILY TRIP',
      deco(G) { const { ctx, W, H } = G; plane(ctx, W - 80, H - 90, 46, '#1f5fa8'); ctx.strokeStyle = '#1f5fa8'; ctx.lineWidth = 3; ctx.setLineDash([10, 10]); ctx.beginPath(); ctx.moveTo(30, H - 40); ctx.quadraticCurveTo(W * 0.4, H - 150, W - 130, H - 80); ctx.stroke(); ctx.setLineDash([]); } },
    { id: 'ski', cat: '가족', name: '스키장', text: '#ffffff', brand: 'SNOW DAY',
      bgDraw(G) { const { ctx, W, H } = G; const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#4a78c8'); g.addColorStop(1, '#9cc4f5'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); },
      deco(G) { const { ctx, W, H } = G; mountain(ctx, 0, H - 130, W, 130); ctx.fillStyle = 'rgba(30,60,120,.25)'; ctx.fillRect(0, H - 8, W, 8); [[34, 30], [W - 34, 50]].forEach(([x, y]) => snowflake(ctx, x, y, 16, '#ffffff')); } },
    // 스포츠 2
    { id: 'court', cat: '스포츠', name: '농구 코트', bg: '#d98b4a', text: '#ffffff', brand: 'BASKETBALL',
      deco(G) { const { ctx, W, H } = G; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 5; ctx.strokeRect(10, 10, W - 20, H - 20); ctx.beginPath(); ctx.arc(W / 2, H - 10, 110, Math.PI, 0); ctx.stroke(); ball(ctx, W - 60, 40, 24); } },
    { id: 'track', cat: '스포츠', name: '운동장 트랙', bg: '#c4513b', text: '#ffffff', brand: 'ON YOUR MARK',
      deco(G) { const { ctx, W, H } = G; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 4; [12, 26].forEach(d => { ctx.beginPath(); ctx.moveTo(d, 0); ctx.lineTo(d, H); ctx.stroke(); ctx.beginPath(); ctx.moveTo(W - d, 0); ctx.lineTo(W - d, H); ctx.stroke(); }); ctx.fillStyle = '#ffffff'; for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#111' : '#fff'; ctx.fillRect(40 + i * 20, H - 22, 20, 12); } } }
  ];

  /* ---------- 위치 계산 ---------- */
  function geometry(f, layout, aspect) {
    const side = f.side || 40, top = f.top || 40, gap = 20, bottom = f.bottom || 170;
    if (layout === 'single') {   // 타임랩스용 1컷 프레임 (aspect = 사진 가로/세로)
      const a = Math.max(0.56, Math.min(1.78, aspect || 4 / 3));
      const cw = 1000, ch = Math.round(cw / a);
      const W = side * 2 + cw, H = top + ch + bottom;
      return { W, H, cells: [{ x: side, y: top, w: cw, h: ch }], text: { x: 0, y: H - bottom, w: W, h: bottom } };
    }
    if (layout === 'grid') {
      const cw = 560, ch = 420;
      const W = side * 2 + cw * 2 + gap, H = top + ch * 2 + gap + bottom;
      const cells = []; for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) cells.push({ x: side + c * (cw + gap), y: top + r * (ch + gap), w: cw, h: ch });
      return { W, H, cells, text: { x: 0, y: H - bottom, w: W, h: bottom } };
    }
    const cw = 580, ch = 435;
    const W = side * 2 + cw, H = top + ch * 4 + gap * 3 + bottom;
    const cells = []; for (let i = 0; i < 4; i++) cells.push({ x: side, y: top + i * (ch + gap), w: cw, h: ch });
    return { W, H, cells, text: { x: 0, y: H - bottom, w: W, h: bottom } };
  }

  // 사진을 칸에 꽉 차게 (off.x, off.y: -1~1, 손가락으로 옮긴 만큼)
  function drawCover(ctx, src, cell, off) {
    const sw = src.width || src.videoWidth, sh = src.height || src.videoHeight;
    const sc = Math.max(cell.w / sw, cell.h / sh);
    const dw = sw * sc, dh = sh * sc;
    const ox = off ? off.x || 0 : 0, oy = off ? off.y || 0 : 0;
    const dx = cell.x + (cell.w - dw) / 2 + ox * (dw - cell.w) / 2;
    const dy = cell.y + (cell.h - dh) / 2 + oy * (dh - cell.h) / 2;
    ctx.drawImage(src, dx, dy, dw, dh);
  }

  // 필터를 픽셀 계산으로 적용 (아이폰 사파리에서도 똑같이 보이게)
  function applyFilter(ctx, cell, flt) {
    if (!flt || flt.id === 'normal') return;
    const x = Math.round(cell.x), y = Math.round(cell.y), w = Math.round(cell.w), h = Math.round(cell.h);
    const img = ctx.getImageData(x, y, w, h); const d = img.data;
    const b = flt.b / 100, c = flt.c / 100, s = flt.s / 100, wm = flt.w || 0;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] * b, g = d[i + 1] * b, bl = d[i + 2] * b;
      r = (r - 128) * c + 128; g = (g - 128) * c + 128; bl = (bl - 128) * c + 128;
      const gray = 0.299 * r + 0.587 * g + 0.114 * bl;
      r = gray + (r - gray) * s; g = gray + (g - gray) * s; bl = gray + (bl - gray) * s;
      r += wm; bl -= wm;
      d[i] = r < 0 ? 0 : r > 255 ? 255 : r; d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g; d[i + 2] = bl < 0 ? 0 : bl > 255 ? 255 : bl;
    }
    ctx.putImageData(img, x, y);
  }

  function fitText(ctx, text, maxW, size, weight, family) {
    let s = size;
    do { ctx.font = `${weight} ${s}px ${family}`; if (ctx.measureText(text).width <= maxW) break; s -= 2; } while (s > 14);
    return s;
  }

  /* ---------- 한 줄(세로 4컷 / 2x2) 그리기 ---------- */
  function renderSingle(opt, scale) {
    const f = getFrame(opt.frameId);
    const layout = opt.layout === 'grid' ? 'grid' : 'strip';
    const geo = geometry(f, layout);
    const cv = document.createElement('canvas');
    cv.width = Math.round(geo.W * scale); cv.height = Math.round(geo.H * scale);
    const ctx = cv.getContext('2d');
    ctx.scale(scale, scale);
    const G = { ctx, W: geo.W, H: geo.H, cells: geo.cells, inCell: (x, y) => geo.cells.some(c => x > c.x - 10 && x < c.x + c.w + 10 && y > c.y - 10 && y < c.y + c.h + 10) };
    // 1) 바탕
    if (f.bgDraw) f.bgDraw(G); else { ctx.fillStyle = f.bg; ctx.fillRect(0, 0, geo.W, geo.H); }
    // 2) 사진 4칸
    const flt = FILTERS.find(x => x.id === opt.filter) || FILTERS[0];
    geo.cells.forEach((cell, i) => {
      ctx.save();
      rr(ctx, cell.x, cell.y, cell.w, cell.h, f.radius || 0); ctx.clip();
      const src = opt.shots && opt.shots[i];
      if (src) {
        drawCover(ctx, src, cell, opt.offsets && opt.offsets[i]);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
        ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(cell.x, cell.y + cell.h * 0.6, cell.w, cell.h * 0.4);
      }
      ctx.restore();
      if (src && scale === 1) applyFilter(ctx, cell, flt);
      else if (src && flt.id !== 'normal') { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); applyFilter(ctx, { x: cell.x * scale, y: cell.y * scale, w: cell.w * scale, h: cell.h * scale }, flt); ctx.restore(); }
    });
    // 3) 장식 + 4) 글씨
    drawOver(ctx, f, G, geo, opt);
    return cv;
  }

  // 장식과 글씨(문구·날짜) 그리기 — 사진 위에 올라가는 부분
  function drawOver(ctx, f, G, geo, opt) {
    if (f.deco) { ctx.save(); f.deco(G); ctx.restore(); }
    const t = geo.text;
    const brand = (opt.caption && opt.caption.trim()) || f.brand;
    const family = f.serif ? SERIF : FONT;
    ctx.save();
    ctx.fillStyle = f.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const big = f.serif ? 58 : 46;
    const fs = fitText(ctx, brand, t.w - 120, big, f.serif ? 700 : 800, family);
    ctx.font = `${f.serif ? 700 : 800} ${fs}px ${family}`;
    const cy = t.y + t.h / 2 - (opt.showDate ? 18 : 0);
    ctx.fillText(brand, t.w / 2, cy);
    if (opt.showDate) {
      ctx.font = `600 26px ${FONT}`; ctx.globalAlpha = 0.85;
      ctx.fillText(opt.dateText || today(), t.w / 2, cy + fs / 2 + 26);
    }
    ctx.restore();
  }

  /* ---------- 영상용: 바탕층 / 장식·글씨층 / 칸 위치를 따로 만들어 둠 ----------
   * 영상은 1초에 30장을 그려야 해서, 바뀌지 않는 부분은 미리 그려 두고
   * 칸 안 영상만 바꿔 그린다. 두 줄 인쇄는 영상에서는 세로 4컷 한 줄로 만든다. */
  function layers(opt, scale) {
    const f = getFrame(opt.frameId);
    const layout = opt.layout === 'grid' || opt.layout === 'single' ? opt.layout : 'strip';
    const geo = geometry(f, layout, opt.aspect);
    const W = Math.round(geo.W * scale / 2) * 2, H = Math.round(geo.H * scale / 2) * 2;   // 영상은 짝수 크기여야 함
    const sx = W / geo.W, sy = H / geo.H;
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.scale(sx, sy); return [c, x]; };
    const [bg, bctx] = mk();
    const G1 = { ctx: bctx, W: geo.W, H: geo.H, cells: geo.cells, inCell: () => false };
    if (f.bgDraw) f.bgDraw(G1); else { bctx.fillStyle = f.bg; bctx.fillRect(0, 0, geo.W, geo.H); }
    const [over, octx] = mk();
    const G2 = { ctx: octx, W: geo.W, H: geo.H, cells: geo.cells, inCell: (x, y) => geo.cells.some(c => x > c.x - 10 && x < c.x + c.w + 10 && y > c.y - 10 && y < c.y + c.h + 10) };
    drawOver(octx, f, G2, geo, opt);
    const cells = geo.cells.map(c => ({ x: Math.round(c.x * sx), y: Math.round(c.y * sy), w: Math.round(c.w * sx), h: Math.round(c.h * sy) }));
    return { W, H, bg, over, cells, radius: (f.radius || 0) * sx };
  }
  // 한 칸 크기 그림 만들기 (위치 맞춤 + 필터까지 미리 적용)
  function cellImage(src, w, h, off, filterId) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    drawCover(x, src, { x: 0, y: 0, w, h }, off);
    applyFilter(x, { x: 0, y: 0, w, h }, FILTERS.find(f => f.id === filterId) || FILTERS[0]);
    return c;
  }
  // 영상 한 장면 그리기: imgs = 칸별 그림(cellImage로 만든 것)
  // imgs[i] 는 그림 하나, 또는 {a, b, f}: a 위에 b를 f(0~1)만큼 겹쳐 부드럽게 (슬로모션용)
  function composeVideoFrame(ctx, L, imgs) {
    ctx.drawImage(L.bg, 0, 0);
    L.cells.forEach((c, i) => {
      const im = imgs[i]; if (!im) return;
      ctx.save(); rr(ctx, c.x, c.y, c.w, c.h, L.radius); ctx.clip();
      if (im.a) {
        ctx.drawImage(im.a, c.x, c.y, c.w, c.h);
        if (im.b && im.f > 0.02) { ctx.globalAlpha = im.f; ctx.drawImage(im.b, c.x, c.y, c.w, c.h); ctx.globalAlpha = 1; }
      } else ctx.drawImage(im, c.x, c.y, c.w, c.h);
      ctx.restore();
    });
    ctx.drawImage(L.over, 0, 0);
  }

  // 전체 그리기: 두 줄 인쇄는 세로 4컷 두 장을 나란히 + 가운데 자르는 선
  function render(opt, scale) {
    scale = scale || 1;
    if (opt.layout !== 'double') return renderSingle(opt, scale);
    const one = renderSingle(Object.assign({}, opt, { layout: 'strip' }), scale);
    const cv = document.createElement('canvas');
    cv.width = one.width * 2; cv.height = one.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(one, 0, 0); ctx.drawImage(one, one.width, 0);
    ctx.strokeStyle = 'rgba(128,128,128,.8)'; ctx.lineWidth = Math.max(1, 3 * scale); ctx.setLineDash([14 * scale, 10 * scale]);
    ctx.beginPath(); ctx.moveTo(one.width, 0); ctx.lineTo(one.width, cv.height); ctx.stroke();
    return cv;
  }

  function today() { const d = new Date(); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`; }
  function getFrame(id) { return FRAMES.find(f => f.id === id) || FRAMES[0]; }

  window.Frames = { FRAMES, CATS, FILTERS, LAYOUTS, render, geometry, getFrame, today, layers, cellImage, composeVideoFrame };
})();
