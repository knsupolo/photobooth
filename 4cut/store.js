/* ============================================================
 * store.js — 포토이스트 네컷: 기기 안 저장소 + 백업 파일
 * ------------------------------------------------------------
 * ▶ 하는 일
 *   1) 사진을 이 기기 브라우저 안 데이터베이스(IndexedDB)에 저장한다.
 *      서버로는 아무것도 보내지 않는다.
 *   2) 갤러리 전체를 압축 파일(.zip) 하나로 내보내고(백업),
 *      그 파일을 다시 불러와 합칠 수 있다(복원).
 * ▶ 왜 ArrayBuffer로 저장하나?
 *   예전 아이폰 사파리는 Blob을 그대로 넣으면 가끔 오류가 났다.
 *   그래서 사진 바이트(ArrayBuffer)와 종류(type)를 따로 저장하고
 *   꺼낼 때 다시 Blob으로 만든다.
 * ============================================================ */
(function () {
  'use strict';
  const DB_NAME = 'photoist4cut';   // 같은 주소의 다른 앱과 겹치지 않는 이름
  const DB_VER = 2;   // 2: 영상 저장 칸(videos) 추가
  let dbPromise = null;

  // 데이터베이스 열기 (처음이면 표 만들기)
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('이 브라우저는 기기 저장을 못 해요')); return; }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('photos')) {
          const s = db.createObjectStore('photos', { keyPath: 'id' });
          s.createIndex('created', 'created');
        }
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        // 영상: 사진 1장에 '컷 영상(cut)'·'타임랩스(tl)' 최대 2개. 키 = 사진id:종류
        if (!db.objectStoreNames.contains('videos')) db.createObjectStore('videos', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  // 한 번의 읽기/쓰기 작업을 Promise로 감싸기
  async function tx(store, mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      const r = fn(s);
      if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('저장이 취소됐어요'));
    });
  }

  async function blobToRec(blob) {
    return { buf: await blob.arrayBuffer(), type: blob.type || 'image/jpeg' };
  }
  function recToBlob(r) { return r && r.buf ? new Blob([r.buf], { type: r.type || 'image/jpeg' }) : null; }

  // 사진 한 장 저장: meta = {frameId, layout, fav}
  async function addPhoto(imageBlob, thumbBlob, meta) {
    const id = meta && meta.id ? meta.id : ('p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    const rec = {
      id,
      created: meta && meta.created ? meta.created : Date.now(),
      fav: !!(meta && meta.fav),
      frameId: (meta && meta.frameId) || '',
      layout: (meta && meta.layout) || '',
      size: imageBlob.size,
      image: await blobToRec(imageBlob),
      thumb: await blobToRec(thumbBlob)
    };
    await tx('photos', 'readwrite', s => s.put(rec));
    return id;
  }

  // 목록 (최신 순). 큰 원본은 빼고 미리보기만 돌려준다.
  async function listPhotos() {
    const all = (await tx('photos', 'readonly', s => s.getAll())) || [];
    let vkeys = [];
    try { vkeys = (await tx('videos', 'readonly', s => s.getAllKeys())) || []; } catch (e) {}
    const vmap = {};
    vkeys.forEach(k => { const [pid, kind] = String(k).split(':'); (vmap[pid] = vmap[pid] || []).push(kind); });
    all.sort((a, b) => b.created - a.created);
    return all.map(r => ({ id: r.id, created: r.created, fav: r.fav, frameId: r.frameId, layout: r.layout, size: r.size, thumb: recToBlob(r.thumb), videos: vmap[r.id] || [] }));
  }

  // 영상 저장/읽기
  async function putVideo(photoId, kind, blob) {
    const rec = { key: photoId + ':' + kind, photoId, kind, created: Date.now(), size: blob.size, buf: await blob.arrayBuffer(), type: blob.type || 'video/mp4' };
    await tx('videos', 'readwrite', s => s.put(rec));
  }
  async function getVideo(photoId, kind) {
    const r = await tx('videos', 'readonly', s => s.get(photoId + ':' + kind));
    return r ? new Blob([r.buf], { type: r.type }) : null;
  }
  async function videoBytes() {
    const all = (await tx('videos', 'readonly', s => s.getAll())) || [];
    let n = 0; all.forEach(r => n += r.size || 0); return { count: all.length, bytes: n };
  }

  async function getPhoto(id) {
    const r = await tx('photos', 'readonly', s => s.get(id));
    if (!r) return null;
    return { id: r.id, created: r.created, fav: r.fav, frameId: r.frameId, layout: r.layout, size: r.size, image: recToBlob(r.image), thumb: recToBlob(r.thumb) };
  }

  async function setFav(id, fav) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction('photos', 'readwrite');
      const s = t.objectStore('photos');
      const g = s.get(id);
      g.onsuccess = () => { if (g.result) { g.result.fav = !!fav; s.put(g.result); } };
      t.oncomplete = () => resolve(true);
      t.onerror = () => reject(t.error);
    });
  }

  async function deletePhoto(id) {
    await tx('photos', 'readwrite', s => s.delete(id));
    try { await tx('videos', 'readwrite', s => { s.delete(id + ':cut'); return s.delete(id + ':tl'); }); } catch (e) {}
  }
  async function hasPhoto(id) { return !!(await tx('photos', 'readonly', s => s.getKey(id))); }

  // 작은 설정값 저장 (마지막 백업 날짜 등)
  async function kvGet(key) { return tx('kv', 'readonly', s => s.get(key)); }
  async function kvSet(key, val) { return tx('kv', 'readwrite', s => s.put(val, key)); }

  // 저장 공간 확인 & "지우지 말아 줘" 요청
  async function storageInfo() {
    let usage = null, quota = null, persisted = null;
    try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); usage = e.usage; quota = e.quota; } } catch (e) {}
    try { if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted(); } catch (e) {}
    return { usage, quota, persisted };
  }
  async function askPersist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {}
    return false;
  }

  /* ---------- 압축 파일(zip) 만들기/읽기: 압축 없이 묶기만 함 ---------- */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  // files: [{name, data(Uint8Array)}] → Blob(zip)
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = f.data;
      const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint16(30, 0, true); c.setUint16(32, 0, true); c.setUint16(34, 0, true); c.setUint16(36, 0, true); c.setUint32(38, 0, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    }
    let cSize = 0; central.forEach(p => { cSize += p.length; });
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cSize, true); e.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
  }

  // zip ArrayBuffer → {이름: Uint8Array}
  function readZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('백업 파일이 아니에요');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const out = {};
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('백업 파일이 망가졌어요');
      const method = dv.getUint16(p + 10, true);
      const size = dv.getUint32(p + 20, true);
      const nLen = dv.getUint16(p + 28, true), xLen = dv.getUint16(p + 30, true), cLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nLen));
      if (method !== 0) throw new Error('이 앱에서 만든 백업 파일만 불러올 수 있어요');
      const ln = dv.getUint16(local + 26, true), lx = dv.getUint16(local + 28, true);
      const start = local + 30 + ln + lx;
      out[name] = u8.slice(start, start + size);
      p += 46 + nLen + xLen + cLen;
    }
    return out;
  }

  // 갤러리 전체 → 백업 zip Blob
  async function exportBackup() {
    const all = (await tx('photos', 'readonly', s => s.getAll())) || [];
    let vids = [];
    try { vids = (await tx('videos', 'readonly', s => s.getAll())) || []; } catch (e) {}
    const files = [], index = [];
    for (const r of all) {
      files.push({ name: 'photos/' + r.id + '.jpg', data: new Uint8Array(r.image.buf) });
      files.push({ name: 'thumbs/' + r.id + '.jpg', data: new Uint8Array(r.thumb.buf) });
      const vlist = [];
      vids.filter(v => v.photoId === r.id).forEach(v => {
        const ext = /mp4/.test(v.type) ? 'mp4' : 'webm';
        const name = 'videos/' + r.id + '_' + v.kind + '.' + ext;
        files.push({ name, data: new Uint8Array(v.buf) });
        vlist.push({ kind: v.kind, type: v.type, file: name });
      });
      index.push({ id: r.id, created: r.created, fav: r.fav, frameId: r.frameId, layout: r.layout, videos: vlist });
    }
    files.unshift({ name: 'index.json', data: new TextEncoder().encode(JSON.stringify({ app: 'photoist-4cut', version: 1, count: index.length, photos: index })) });
    return { blob: makeZip(files), count: index.length };
  }

  // 백업 zip → 합치기 (이미 있는 사진은 건너뜀)
  async function importBackup(buf) {
    const z = readZip(buf);
    if (!z['index.json']) throw new Error('포토이스트 네컷 백업 파일이 아니에요');
    const idx = JSON.parse(new TextDecoder().decode(z['index.json']));
    if (!idx || idx.app !== 'photoist-4cut' || !Array.isArray(idx.photos)) throw new Error('포토이스트 네컷 백업 파일이 아니에요');
    let added = 0, skipped = 0;
    for (const m of idx.photos) {
      const img = z['photos/' + m.id + '.jpg'], th = z['thumbs/' + m.id + '.jpg'];
      if (!img || !th) { skipped++; continue; }
      if (await hasPhoto(m.id)) { skipped++; continue; }
      await addPhoto(new Blob([img], { type: 'image/jpeg' }), new Blob([th], { type: 'image/jpeg' }), m);
      for (const v of (m.videos || [])) { if (z[v.file] && (v.kind === 'cut' || v.kind === 'tl')) await putVideo(m.id, v.kind, new Blob([z[v.file]], { type: v.type || 'video/mp4' })); }
      added++;
    }
    return { added, skipped };
  }

  window.Store = { openDB, addPhoto, listPhotos, getPhoto, setFav, deletePhoto, putVideo, getVideo, videoBytes, kvGet, kvSet, storageInfo, askPersist, exportBackup, importBackup, _makeZip: makeZip, _readZip: readZip, _crc32: crc32 };
})();
