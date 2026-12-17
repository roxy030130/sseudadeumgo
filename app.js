(() => {
  const { store } = window;
  const $ = (sel) => document.querySelector(sel);
  const main = $('#main');
  const DRAFT = 'sseudam-draft';
  const MAX_PHOTOS = 10;
  const PAGE = 15;

  let posts = [];
  let us = {};
  let ready = false;
  let problem = ''; // 'denied' | 'load'
  let shown = PAGE;
  let editor = null; // { id, photos: [{id,w,h,full?,thumb?}], busy }
  let installPrompt = null;

  // ---------- 도구 ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const dayNo = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);
  const prettyDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('ko-KR', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC',
  });
  const newId = () => {
    // randomUUID 는 https 가 아닌 주소에서 없을 수 있다.
    const b = crypto.getRandomValues(new Uint8Array(12));
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  };
  const me = () => store.user?.uid;
  const nameOf = (uid) => us.names?.[uid] || (uid === me() ? '나' : '상대');
  // 두 기기에서 같은 사람이 같은 색이 되도록 uid 순서로 정한다.
  const colorOf = (uid) => Math.max(0, [...new Set([...Object.keys(us.names || {}), me()])].sort().indexOf(uid)) % 2;
  const who = (uid) => `<span class="who p${colorOf(uid)}">${esc(nameOf(uid))}</span>`;
  const studyOf = (uid) => us.study?.[uid] || {};
  // 1: 24시간 안에 공부, 2: 3일 연속, 3: 7일 연속. 하루를 통째로 쉬면 꺼진다.
  function flameOf(uid) {
    const s = studyOf(uid);
    if (!s.last || !s.date) return 0;
    if (dayNo(today()) - dayNo(s.date) <= 1 && s.streak >= 3) return s.streak >= 7 ? 3 : 2;
    return Date.now() - s.last < 864e5 ? 1 : 0;
  }
  function flameText(uid) {
    const { streak } = studyOf(uid);
    const level = flameOf(uid);
    if (!level) return '공부하면 테두리에 불이 붙어요';
    return streak > 1 ? `${streak}일 연속으로 타오르는 중` : '오늘의 불꽃이 붙었어요';
  }
  // 원 둘레에 불꽃 혀를 두른다. 위쪽일수록 길고, 모든 끝이 위로 휜다.
  function flamePath(count, size, seed) {
    const at = (angle, r) => [Math.cos(angle) * r, Math.sin(angle) * r];
    const f = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
    const step = (Math.PI * 2) / count;
    let d = `M${f(at(0, 34))}`;
    for (let i = 0; i < count; i++) {
      const mid = (i + 0.5) * step;
      const up = (1 - Math.sin(mid)) / 2;
      const h = size * (0.35 + up * 0.65) * (0.75 + 0.25 * Math.sin(i * 2.4 + seed));
      const [tx, ty] = at(mid, 35 + h * 0.55);
      const tip = [tx * 0.97, ty - h * 0.6];
      d += `Q${f(at(i * step + step * 0.12, 37 + h * 0.5))} ${f(tip)}Q${f(at((i + 1) * step - step * 0.25, 35 + h * 0.2))} ${f(at((i + 1) * step, 34))}`;
    }
    return `${d}Z`;
  }
  const FLAMES = [[], [[13, 16, 0]], [[14, 21, 0], [12, 14, 2]], [[15, 28, 0], [14, 20, 2], [12, 12, 4]]]
    .map((layers) => layers.map(([n, h, seed], i) => `<path class="f${i + (3 - layers.length)}" d="${flamePath(n, h, seed)}"/>`).join(''));
  const photoOf = (uid) => { const p = us.photos?.[uid]; return /^data:image\/jpeg;base64,[\w+/=]+$/.test(p) ? p : ''; };
  function avatar(uid, size = '') {
    const level = flameOf(uid);
    const photo = photoOf(uid);
    const label = level ? `${nameOf(uid)}, ${flameText(uid)}` : nameOf(uid);
    return `<span class="avatar ${size} p${colorOf(uid)} fire${level}" role="img" aria-label="${esc(label)}">${level ? `<svg class="flame" viewBox="-60 -66 120 120" aria-hidden="true">${FLAMES[level]}</svg>` : ''}<span class="face">${photo ? `<img src="${photo}" alt="">` : esc([...nameOf(uid)][0])}</span></span>`;
  }
  const findPost = (id) => posts.find((p) => p.id === id);

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 3200);
  }
  function fail(e, what) {
    console.error(e);
    const why = {
      offline: '인터넷에 연결한 뒤 다시 해 주세요.',
      'permission-denied': '이 계정에는 권한이 없어요.',
      'resource-exhausted': '오늘의 무료 사용량을 다 썼어요. 내일 다시 해 주세요.',
    }[e.code] || '잠시 뒤 다시 해 주세요.';
    toast(`${what} ${why}`);
  }

  // ---------- 사진 ----------
  const urls = new Map(); // 'photos/id' -> blob 주소
  const pendingUrls = new Map();
  function remember(kind, id, blob) {
    const key = `${kind}/${id}`;
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
    return urls.get(key);
  }
  function photoUrl(kind, id) {
    const key = `${kind}/${id}`;
    if (urls.has(key)) return Promise.resolve(urls.get(key));
    if (!pendingUrls.has(key)) {
      pendingUrls.set(key, store.photo(id, kind)
        .then((blob) => { if (!blob) throw new Error(`사진 없음: ${key}`); return remember(kind, id, blob); })
        .finally(() => pendingUrls.delete(key)));
    }
    return pendingUrls.get(key);
  }
  const img = (kind, p, alt) => {
    const url = urls.get(`${kind}/${p.id}`);
    return `<img ${url ? `src="${url}"` : `data-kind="${kind}" data-photo="${esc(p.id)}"`} width="${+p.w || 1}" height="${+p.h || 1}" alt="${esc(alt)}" draggable="false">`;
  };
  async function loadImg(el) {
    try { el.src = await photoUrl(el.dataset.kind, el.dataset.photo); } catch (e) { console.error(e); el.classList.add('broken'); el.alt = '사진을 불러오지 못했어요'; }
  }
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { seen.unobserve(e.target); loadImg(e.target); }
  }), { rootMargin: '600px' });
  const hydrate = () => document.querySelectorAll('img[data-photo]:not([src])').forEach((el) => seen.observe(el));

  const toJpeg = (canvas, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('변환 실패'))), 'image/jpeg', q));
  function draw(source, sx, sy, sw, sh, w, h) {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
    return c;
  }
  // 무료 저장 공간(문서 하나 1MB)에 맞게 줄인다. 다시 그리면서 촬영 위치 정보도 사라진다.
  async function shrink(file) {
    const src = URL.createObjectURL(file);
    try {
      const im = new Image();
      im.src = src;
      await im.decode();
      const { naturalWidth: W, naturalHeight: H } = im;
      let side = 1600; let q = 0.82; let full; let w; let h;
      for (;;) {
        const k = Math.min(1, side / Math.max(W, H));
        w = Math.max(1, Math.round(W * k)); h = Math.max(1, Math.round(H * k));
        full = await toJpeg(draw(im, 0, 0, W, H, w, h), q);
        if (full.size < 900_000) break;
        if (q > 0.6) q -= 0.1; else side *= 0.8;
      }
      const s = Math.min(W, H);
      const thumb = await toJpeg(draw(im, (W - s) / 2, (H - s) / 2, s, s, 400, 400), 0.75);
      return { id: newId(), w, h, full, thumb };
    } finally { URL.revokeObjectURL(src); }
  }

  async function changeFace(file) {
    const src = URL.createObjectURL(file);
    try {
      const im = new Image();
      im.src = src;
      await im.decode();
      const s = Math.min(im.naturalWidth, im.naturalHeight);
      const c = draw(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 240, 240);
      await store.mergeUs({ photos: { [me()]: c.toDataURL('image/jpeg', 0.8) } }, true);
      $('#my-avatar').innerHTML = avatar(me(), 'lg');
      toast('프로필 사진을 바꿨어요.');
    } catch (e) { fail(e, '프로필 사진을 바꾸지 못했어요.'); } finally { URL.revokeObjectURL(src); }
  }

  // ---------- 쓰담 ----------
  const pendingPats = new Map();
  let patTimer;
  const patCount = (p) => Object.values(p.pats || {}).reduce((a, b) => a + b, 0) + (pendingPats.get(p.id) || 0);
  function flushPats() {
    clearTimeout(patTimer);
    const list = [...pendingPats];
    pendingPats.clear();
    list.forEach(([id, n]) => {
      store.pat(id, n).catch((e) => fail(e, '쓰담을 남기지 못했어요.'));
      if (findPost(id)?.uid !== me()) alarm.notify('pat', id);
    });
  }
  function pat(id, x, y) {
    const p = findPost(id);
    if (!p) return;
    pendingPats.set(id, (pendingPats.get(id) || 0) + 1);
    document.querySelectorAll(`[data-count="${CSS.escape(id)}"]`).forEach((el) => { el.textContent = patCount(p); });
    const f = Object.assign(document.createElement('span'), { className: `float p${colorOf(me())}`, textContent: '쓰담' });
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    f.setAttribute('aria-hidden', 'true');
    document.body.append(f);
    setTimeout(() => f.remove(), 800);
    navigator.vibrate?.(8);
    clearTimeout(patTimer);
    patTimer = setTimeout(flushPats, 900);
  }
  // 사진 위에서 좌우로 문지르면 방향이 바뀔 때마다 한 번 쓰담.
  let rub = null;
  let rubbed = false;
  document.addEventListener('pointerdown', (e) => {
    rubbed = false;
    const el = e.target.closest('[data-rub]');
    rub = el ? { id: el.dataset.rub, turn: e.clientX, dir: 0 } : null;
  });
  document.addEventListener('pointermove', (e) => {
    if (!rub) return;
    const d = e.clientX - rub.turn;
    if (rub.dir && Math.sign(d) === rub.dir) { rub.turn = e.clientX; return; }
    if (Math.abs(d) < 22) return;
    if (rub.dir) pat(rub.id, e.clientX, e.clientY);
    rubbed = true;
    rub.dir = Math.sign(d);
    rub.turn = e.clientX;
  });
  ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => { rub = null; }));
  window.addEventListener('pagehide', flushPats);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushPats(); });

  // ---------- 임시 글 ----------
  const emptyDraft = () => ({ date: today(), text: '', words: [] });
  const getDraft = () => {
    try { return { ...emptyDraft(), ...JSON.parse(localStorage.getItem(DRAFT)) }; } catch { return emptyDraft(); }
  };
  const setDraft = (d) => localStorage.setItem(DRAFT, JSON.stringify(d));
  function collect(word) {
    const d = getDraft();
    if (d.words.some((w) => w.jp === word.jp)) return toast('이미 담은 표현이에요.');
    d.words.push(word);
    setDraft(d);
    toast(`담았어요. ‘올리기’에 표현 ${d.words.length}개가 있어요.`);
  }

  const alarm = window.createAlarm({ esc, toast, fail, me, getUs: () => us });
  const japanese = window.createJapanese({ esc, toast, today, dayNo, getPosts: () => posts, collect, render: () => render(),
    avatar, flameText,
    getStudy: () => ({ ...studyOf(me()), uid: me() }),
    saveStudy: (patch) => {
      // 저장을 기다리지 않고 화면에 먼저 반영해서 불꽃과 다음 스테이지가 바로 보이게 한다.
      const old = studyOf(me());
      us = { ...us, study: { ...us.study, [me()]: { ...old, ...patch, stars: { ...old.stars, ...patch.stars } } } };
      store.mergeUs({ study: { [me()]: patch } }).then(alarm.sync).catch((e) => fail(e, '공부 기록을 저장하지 못했어요.'));
    },
    partner: () => {
      const uid = Object.keys(us.names || {}).find((x) => x !== me());
      return uid && { uid, name: nameOf(uid), study: studyOf(uid) };
    },
  });

  // ---------- 화면 ----------
  function photosView(p) {
    if (!p.photos.length) return '';
    const alt = (i) => `${prettyDate(p.date)} 사진 ${i + 1}`;
    const n = p.photos.length;
    const cells = p.photos.slice(0, n === 2 ? 2 : 4);
    const ratio = Math.max(0.8, Math.min(1.8, p.photos[0].w / p.photos[0].h || 1));
    return `<div class="photos n${Math.min(n, 4)}" data-rub="${esc(p.id)}" style="--ratio:${ratio}">${cells.map((ph, i) => `<button data-act="view" data-id="${esc(p.id)}" data-i="${i}" aria-label="${esc(alt(i))} 크게 보기">${img(n > 2 && i ? 'thumbs' : 'photos', ph, alt(i))}${i === 3 && n > 4 ? `<b>+${n - 4}</b>` : ''}</button>`).join('')}</div>`;
  }
  const commentView = (p, c, full) => `<li>${who(c.uid)} <span>${esc(c.text)}</span>${full && c.uid === me() ? `<button class="text small" data-act="uncomment" data-id="${esc(p.id)}" data-c="${esc(c.id)}" aria-label="댓글 지우기">지우기</button>` : ''}</li>`;

  function postCard(p, full) {
    const comments = [...p.comments].sort((a, b) => a.at - b.at);
    return `<article class="post p${colorOf(p.uid)}">
      <header>${avatar(p.uid)}${who(p.uid)}<a class="meta" href="#/post/${esc(p.id)}">${prettyDate(p.date)}</a>${p.uid === me() ? `<details class="menu"><summary aria-label="이 기록 고치기와 지우기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg></summary><div><a href="#/edit/${esc(p.id)}">고치기</a><button data-act="delete" data-id="${esc(p.id)}">지우기</button></div></details>` : ''}</header>
      ${photosView(p)}
      ${p.text ? `<p class="body${full ? '' : ' clamp'}">${esc(p.text)}</p>` : ''}
      ${p.words.length ? (full ? `<h2>오늘 배운 일본어</h2>${japanese.wordList(p.words)}`
        : `<p class="learned">일본어 ${p.words.slice(0, 2).map((w) => `<span lang="ja">${esc(w.jp)}</span>`).join(' ')}${p.words.length > 2 ? ` 외 ${p.words.length - 2}개` : ''}</p>`) : ''}
      <div class="bar">
        <button class="pat" data-act="pat" data-id="${esc(p.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9q4.5-5 9 0t9 0M3 16.5q4.5-5 9 0t9 0"/></svg>쓰담 <span data-count="${esc(p.id)}">${patCount(p)}</span></button>
        ${full ? '' : `<a class="text" href="#/post/${esc(p.id)}">댓글 ${comments.length}</a>`}
      </div>
      ${comments.length ? `<ul class="comments">${(full ? comments : comments.slice(-2)).map((c) => commentView(p, c, full)).join('')}</ul>` : ''}
    </article>`;
  }

  function feedView() {
    if (!posts.length) {
      return `<div class="empty"><h1>첫 사진을 올려 볼까요?</h1><p>여기에 둘의 사진과 이야기가 날짜순으로 쌓여요. 사진을 좌우로 문지르면 쓰담을 남길 수 있어요.</p>
        <div class="row"><a class="btn main" href="#/write">사진 올리기</a>${us.names?.[me()] ? '' : '<a class="btn" href="#/us">우리 정보 적기</a>'}</div></div>`;
    }
    return `<h1 class="sr">피드</h1>${posts.slice(0, shown).map((p) => postCard(p)).join('')}
      ${posts.length > shown ? '<div class="row center"><button class="btn" data-act="more">이전 기록 더 보기</button></div>' : ''}`;
  }

  function postView(id) {
    const p = findPost(id);
    if (!p) return '<div class="empty"><p>이 기록을 찾을 수 없어요. 지워졌을 수 있어요.</p><div class="row"><a class="btn" href="#/">피드로 가기</a></div></div>';
    return `${postCard(p, true)}
      <form class="comment-form" id="comment" data-id="${esc(id)}"><input name="text" maxlength="500" required autocomplete="off" placeholder="댓글 쓰기" aria-label="댓글"><button class="btn main">남기기</button></form>
      ${p.uid === me() ? `<div class="row actions"><a class="btn" href="#/edit/${esc(id)}">글과 사진 고치기</a><button class="btn" data-act="delete" data-id="${esc(id)}">기록 지우기</button></div>` : ''}`;
  }

  function albumView() {
    const months = new Map();
    posts.forEach((p) => p.photos.forEach((ph, i) => {
      const key = p.date.slice(0, 7);
      if (!months.has(key)) months.set(key, []);
      months.get(key).push({ p, ph, i });
    }));
    if (!months.size) return '<div class="head"><h1>앨범</h1></div><div class="empty"><p>올린 사진이 월별로 모이는 곳이에요.</p><div class="row"><a class="btn main" href="#/write">사진 올리기</a></div></div>';
    return `<div class="head"><h1>앨범</h1></div>${[...months].map(([key, list]) => `<section class="month">
      <h2>${+key.slice(0, 4)}년 ${+key.slice(5)}월 <span class="meta">${list.length}장</span></h2>
      <div class="grid">${list.map(({ p, ph, i }) => `<button data-act="view" data-id="${esc(p.id)}" data-i="${i}" aria-label="${prettyDate(p.date)} 사진 크게 보기">${img('thumbs', { id: ph.id, w: 1, h: 1 }, '')}</button>`).join('')}</div></section>`).join('')}`;
  }

  const wordRow = (w = {}) => `<div class="word-row">
      <input name="jp" lang="ja" aria-label="일본어" placeholder="일본어" value="${esc(w.jp)}">
      <input name="read" aria-label="발음" placeholder="발음" value="${esc(w.read)}">
      <input name="ko" aria-label="뜻" placeholder="뜻" value="${esc(w.ko)}">
      <button type="button" class="text" data-act="remove-word">빼기</button></div>`;
  const pickedView = () => `${editor.photos.map((ph, i) => `<div class="pick">${img('thumbs', { id: ph.id, w: 1, h: 1 }, `고른 사진 ${i + 1}`)}<button type="button" data-act="remove-photo" data-i="${i}" aria-label="사진 ${i + 1} 빼기">빼기</button></div>`).join('')}
      ${editor.photos.length < MAX_PHOTOS ? `<label class="add"><input type="file" id="files" accept="image/*" multiple>${editor.busy ? '준비 중…' : '사진 고르기'}</label>` : ''}`;
  function drawPicked() { const el = $('#picked'); if (el) { el.innerHTML = pickedView(); hydrate(); } }

  function formView(id) {
    const old = id && findPost(id);
    if (id && (!old || old.uid !== me())) return postView(id);
    if (!editor || editor.id !== (id || '')) editor = { id: id || '', photos: old ? [...old.photos] : [], busy: false };
    const d = old || getDraft();
    return `<form class="form" id="form" autocomplete="off">
      <div class="head"><h1>${old ? '기록 고치기' : '오늘을 남기기'}</h1></div>
      <div id="picked" class="grid">${pickedView()}</div>
      <div class="field"><label for="f-text">이야기</label><textarea id="f-text" name="text" maxlength="5000" placeholder="오늘 어땠어요?">${esc(d.text)}</textarea></div>
      <div class="field"><label for="f-date">날짜</label><input id="f-date" name="date" type="date" required value="${esc(d.date)}"></div>
      <details ${d.words.length ? 'open' : ''}><summary>오늘 배운 일본어도 적기</summary>
        <div id="rows">${(d.words.length ? d.words : [{}]).map(wordRow).join('')}</div>
        <button type="button" class="btn" data-act="add-word">표현 추가</button></details>
      <div class="row submit"><button class="btn main" id="submit">${old ? '고친 내용 저장' : '올리기'}</button>${old ? `<a class="btn" href="#/post/${esc(id)}">취소</a>` : ''}</div>
    </form>`;
  }

  function usView() {
    const years = [...new Set(posts.map((p) => p.date.slice(0, 4)))];
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const count = posts.reduce((n, p) => n + p.photos.length, 0);
    return `<div class="head"><h1>우리</h1></div>
      <p class="totals">기록 ${posts.length}개, 사진 ${count}장</p>
      <div class="me-card"><span id="my-avatar">${avatar(me(), 'lg')}</span><div><h2>${flameText(me())}</h2>
        <label class="btn pick-face"><input type="file" id="face" accept="image/*">프로필 사진 바꾸기</label></div></div>
      <form class="form" id="us" autocomplete="off">
        <div class="field"><label for="u-name">내 이름이나 별명</label><input id="u-name" name="name" maxlength="12" required value="${esc(us.names?.[me()])}"></div>
        <div class="two"><div class="field"><label for="u-since">만난 날</label><input id="u-since" name="since" type="date" value="${esc(us.since)}"></div>
        <div class="field"><label for="u-trip">일본 여행 가는 날</label><input id="u-trip" name="trip" type="date" value="${esc(us.trip)}"></div></div>
        <button class="btn main">저장</button>
      </form>
      ${alarm.view()}
      <section class="box"><h2>공부 불꽃</h2><ul class="flames">
        <li><b>24시간</b> 스테이지나 복습을 하나 마치면 불이 붙어요.</li><li><b>3일 연속</b> 불꽃이 커지고 일렁여요.</li><li><b>7일 연속</b> 활활 타올라요. 하루를 통째로 쉬면 꺼져요.</li></ul></section>
      ${standalone ? '' : `<section class="box"><h2>휴대폰에 앱으로 설치하기</h2>
        ${installPrompt ? '<button class="btn main" data-act="install">이 기기에 설치</button>' : `<p><b>아이폰</b> 사파리에서 공유 버튼을 누르고 ‘홈 화면에 추가’를 고르세요.</p>
        <p><b>안드로이드</b> 크롬 메뉴에서 ‘홈 화면에 추가’ 또는 ‘앱 설치’를 고르세요.</p>`}</section>`}
      <section class="box"><h2>백업</h2><p>사진과 글을 파일 하나로 받아 둘 수 있어요.</p>
        <div class="row">${years.map((y) => `<button class="btn" data-act="export" data-y="${esc(y)}">${esc(y)}년 받기</button>`).join('')}<button class="btn" data-act="import">백업 불러오기</button></div></section>
      ${store.shared ? '<button class="text" data-act="sign-out">로그아웃</button>' : '<p class="meta">체험 모드예요. 글과 사진이 이 기기에만 저장돼요.</p>'}`;
  }

  const loginView = () => `<form class="form login" id="login">
      <img class="logo" src="icons/logo.webp" width="560" height="560" alt="쓰다듬고">
      <h1>둘만의 공간이에요</h1><p class="meta">등록된 두 사람만 들어올 수 있어요.</p>
      <div class="field"><label for="l-email">이메일</label><input id="l-email" name="email" type="email" required autocomplete="username"></div>
      <div class="field"><label for="l-pw">비밀번호</label><input id="l-pw" name="password" type="password" required autocomplete="current-password"></div>
      <button class="btn main">들어가기</button></form>`;

  const route = () => {
    const [page = '', id = ''] = location.hash.replace(/^#\/?/, '').split('/');
    return { page, id };
  };

  function render() {
    const { page, id } = route();
    const inside = ready && store.user && !problem;
    const lesson = inside && page === 'japanese' && japanese.inLesson();
    $('#nav').hidden = !inside || lesson;
    document.body.classList.toggle('in-lesson', lesson);
    $('#days').textContent = '';
    if (!store.user && (ready || store.shared)) { main.innerHTML = problem === 'load' ? problemView() : loginView(); return; }
    if (problem) { main.innerHTML = problemView(); return; }
    if (!ready) { main.innerHTML = '<p class="empty">불러오는 중…</p>'; return; }

    const typed = $('#comment input')?.value;
    const typing = document.activeElement?.closest?.('#comment');
    const views = { '': feedView, post: postView, album: albumView, write: () => formView(), edit: formView, japanese: japanese.view, us: usView };
    main.innerHTML = (views[page] || feedView)(id);
    const input = $('#comment input');
    if (input && typed) input.value = typed;
    if (input && typing) input.focus();
    hydrate();

    const t = dayNo(today());
    const bits = [];
    if (us.since && dayNo(us.since) <= t) bits.push(`함께 ${t - dayNo(us.since) + 1}일째`);
    if (us.trip && dayNo(us.trip) >= t) bits.push(dayNo(us.trip) === t ? '오늘 일본 출발' : `일본까지 ${dayNo(us.trip) - t}일`);
    $('#days').textContent = bits.join(', ');
    const current = { '': '#/', post: '#/', edit: '#/write' }[page] || `#/${page}`;
    document.querySelectorAll('nav a').forEach((a) => {
      if (a.getAttribute('href') === current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  const problemView = () => (problem === 'denied'
    ? `<div class="empty"><h1>아직 등록되지 않은 계정이에요</h1><p>Firestore 규칙에 이 UID를 넣어 주세요.</p><p><code>${esc(me())}</code></p><div class="row"><button class="btn" data-act="sign-out">로그아웃</button></div></div>`
    : '<div class="empty"><h1>연결하지 못했어요</h1><p>인터넷 연결과 Firebase 설정을 확인해 주세요.</p><div class="row"><button class="btn" data-act="reload">다시 불러오기</button></div></div>');

  // ---------- 사진 크게 보기 ----------
  const viewer = $('#viewer');
  let view = null;
  async function showPhoto() {
    const p = findPost(view.id);
    const ph = p?.photos[view.i];
    if (!ph) return viewer.close();
    const n = p.photos.length;
    viewer.innerHTML = `<div class="stage">${img('photos', ph, `${prettyDate(p.date)} 사진 ${view.i + 1}`)}</div>
      <div class="row"><button class="btn" data-act="close">닫기</button>
      ${n > 1 ? `<button class="btn" data-act="prev">이전</button><span>${view.i + 1} / ${n}</span><button class="btn" data-act="next">다음</button>` : ''}
      <button class="btn" data-act="save-photo">저장</button>${p.uid === me() ? '<button class="btn" data-act="delete-photo">지우기</button>' : ''}<a class="btn" href="#/post/${esc(p.id)}">기록 보기</a></div>`;
    const el = viewer.querySelector('img');
    if (!el.src) loadImg(el);
    if (!viewer.open) viewer.showModal();
  }
  const step = (d) => { const n = findPost(view.id)?.photos.length || 1; view.i = (view.i + d + n) % n; showPhoto(); };
  viewer.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });

  function download(href, name) {
    const a = Object.assign(document.createElement('a'), { href, download: name });
    document.body.append(a);
    a.click();
    a.remove();
  }
  async function saveFile(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    // 아이폰 홈 화면 앱에서는 공유 창으로 저장하는 편이 확실하다.
    if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    download(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ---------- 백업 ----------
  const toDataUrl = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  async function exportYear(year) {
    const list = posts.filter((p) => p.date.startsWith(year));
    const photos = list.flatMap((p) => p.photos);
    const parts = [`{"app":"sseudadeumgo","us":${JSON.stringify(us)},"posts":${JSON.stringify(list)},"photos":{`];
    let missing = 0;
    let first = true;
    for (const [i, ph] of photos.entries()) {
      toast(`사진 모으는 중 ${i + 1}/${photos.length}`);
      const [full, thumb] = await Promise.all([store.photo(ph.id, 'photos'), store.photo(ph.id, 'thumbs')]);
      if (!full || !thumb) { missing++; continue; }
      // 사진마다 Blob 으로 묶어 큰 문자열이 메모리에 쌓이지 않게 한다.
      parts.push(new Blob([`${first ? '' : ','}${JSON.stringify(ph.id)}:${JSON.stringify([await toDataUrl(full), await toDataUrl(thumb)])}`]));
      first = false;
    }
    parts.push('}}');
    await saveFile(new Blob(parts, { type: 'application/json' }), `쓰다듬고-${year}.json`);
    toast(missing ? `백업했어요. 사진 ${missing}장은 찾지 못했어요.` : '백업을 만들었어요.');
  }
  const okId = (v) => /^[\w-]{1,64}$/.test(v);
  function cleanPost(p) {
    if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(p.date) || Number.isNaN(Date.parse(p.date))) return null;
    const s = (v) => String(v ?? '');
    const list = (v) => (Array.isArray(v) ? v : []);
    return {
      id: okId(p.id) ? p.id : newId(),
      uid: !p.uid || p.uid === 'me' ? me() : s(p.uid),
      date: p.date,
      text: [p.title, p.text ?? p.body].filter(Boolean).map(s).join('\n'),
      photos: list(p.photos).filter((x) => okId(x?.id)).map((x) => ({ id: x.id, w: +x.w || 1, h: +x.h || 1 })),
      words: list(p.words).map((w) => ({ jp: s(w?.jp), read: s(w?.read), ko: s(w?.ko) })),
      pats: Object.fromEntries(Object.entries(p.pats || {}).filter(([k]) => okId(k)).map(([k, v]) => [k === 'me' ? me() : k, +v || 0])),
      comments: list(p.comments).map((c) => ({ id: s(c?.id) || newId(), uid: c?.uid === 'me' ? me() : s(c?.uid), text: s(c?.text), at: +c?.at || 0 })),
      createdAt: +p.createdAt || Date.now(),
    };
  }
  function importBackup() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      try {
        const data = JSON.parse(await input.files[0].text());
        const items = (Array.isArray(data) ? data : data.posts).map(cleanPost).filter(Boolean).filter((p) => !findPost(p.id));
        for (const [i, p] of items.entries()) {
          toast(`불러오는 중 ${i + 1}/${items.length}`);
          for (const ph of p.photos) {
            const pair = data.photos?.[ph.id];
            if (!pair?.every((u) => /^data:image\/jpeg;base64,/.test(u))) continue;
            const [full, thumb] = await Promise.all(pair.map((u) => fetch(u).then((r) => r.blob())));
            await store.putPhoto(ph.id, full, thumb);
          }
          await store.savePost(p);
        }
        render();
        toast(items.length ? `기록 ${items.length}개를 불러왔어요.` : '새로 불러올 기록이 없어요.');
      } catch (e) { fail(e, '백업을 불러오지 못했어요.'); }
    };
    input.click();
  }

  // ---------- 동작 ----------
  const readForm = (form) => ({
    date: form.elements.date.value,
    text: form.elements.text.value.trim(),
    words: [...form.querySelectorAll('.word-row')].map((row) => Object.fromEntries(
      [...row.querySelectorAll('input')].map((i) => [i.name, i.value.trim()]))).filter((w) => w.jp || w.read || w.ko),
  });
  const saveDraft = () => { const f = $('#form'); if (f && editor && !editor.id) setDraft(readForm(f)); };

  async function addFiles(files) {
    const target = editor;
    const room = MAX_PHOTOS - target.photos.length;
    if (files.length > room) toast(`한 번에 ${MAX_PHOTOS}장까지 올릴 수 있어요.`);
    target.busy = true;
    drawPicked();
    let bad = 0;
    for (const file of files.slice(0, room)) {
      try {
        const ph = await shrink(file);
        remember('photos', ph.id, ph.full);
        remember('thumbs', ph.id, ph.thumb);
        target.photos.push(ph);
      } catch (e) { console.error(e); bad++; }
      if (editor === target) drawPicked();
    }
    target.busy = false;
    if (editor === target) drawPicked();
    if (bad) toast(`사진 ${bad}장을 열지 못했어요. JPG나 PNG로 바꿔서 올려 주세요.`);
  }

  async function submitPost(form) {
    if (editor.busy) return toast('사진을 준비하고 있어요. 잠시만요.');
    const data = readForm(form);
    if (!editor.photos.length && !data.text && !data.words.length) return toast('사진이나 이야기를 하나 이상 남겨 주세요.');
    const old = editor.id ? findPost(editor.id) : null;
    const current = editor;
    const btn = $('#submit');
    const label = btn.textContent;
    // 올리는 동안 사진이나 글이 바뀌지 않게 잠근다.
    form.inert = true;
    current.busy = true;
    try {
      const fresh = current.photos.filter((ph) => ph.full);
      for (const [i, ph] of fresh.entries()) {
        btn.textContent = `사진 올리는 중 ${i + 1}/${fresh.length}`;
        await store.putPhoto(ph.id, ph.full, ph.thumb);
        delete ph.full; // 중간에 끊겨도 이미 올린 사진은 다시 올리지 않는다.
        delete ph.thumb;
      }
      const fields = { ...data, photos: current.photos.map(({ id, w, h }) => ({ id, w, h })) };
      const id = old?.id || newId();
      if (old) {
        const gone = old.photos.filter((a) => !fields.photos.some((b) => b.id === a.id));
        await store.editPost(id, fields);
        for (const ph of gone) await store.dropPhoto(ph.id);
      } else {
        await store.savePost({ id, uid: me(), ...fields, pats: {}, comments: [], createdAt: Date.now() });
        alarm.notify('post', id);
        localStorage.removeItem(DRAFT);
      }
      editor = null;
      location.hash = old ? `#/post/${id}` : '#/';
      toast(old ? '고친 내용을 저장했어요.' : '올렸어요.');
    } catch (e) {
      current.busy = false;
      form.inert = false;
      btn.textContent = label;
      fail(e, '올리지 못했어요.');
    }
  }

  const actions = {
    ...japanese.actions,
    ...alarm.actions,
    pat: (el) => { const r = el.getBoundingClientRect(); pat(el.dataset.id, r.left + r.width / 2, r.top); },
    more: () => { shown += PAGE; render(); },
    view: (el) => { view = { id: el.dataset.id, i: +el.dataset.i }; showPhoto(); },
    close: () => viewer.close(),
    prev: () => step(-1),
    next: () => step(1),
    'save-photo': async () => {
      const p = findPost(view.id);
      try { await saveFile(await store.photo(p.photos[view.i].id, 'photos'), `쓰다듬고-${p.date}-${view.i + 1}.jpg`); } catch (e) { fail(e, '사진을 저장하지 못했어요.'); }
    },
    'add-word': () => { $('#rows').insertAdjacentHTML('beforeend', wordRow()); $('#rows').lastElementChild.querySelector('input').focus(); },
    'remove-word': (el) => { el.closest('.word-row').remove(); saveDraft(); },
    'remove-photo': (el) => { editor.photos.splice(+el.dataset.i, 1); drawPicked(); },
    uncomment: (el) => {
      const c = findPost(el.dataset.id)?.comments.find((x) => x.id === el.dataset.c);
      if (c) store.uncomment(el.dataset.id, c).catch((e) => fail(e, '댓글을 지우지 못했어요.'));
    },
    delete: async (el) => {
      const p = findPost(el.dataset.id);
      if (!p || !confirm(p.photos.length ? `이 기록과 사진 ${p.photos.length}장을 지울까요? 되돌릴 수 없어요.` : '이 기록을 지울까요? 되돌릴 수 없어요.')) return;
      try {
        await store.removePost(p.id);
        location.hash = '#/';
        toast('기록을 지웠어요.');
        for (const ph of p.photos) await store.dropPhoto(ph.id);
      } catch (e) { fail(e, '다 지우지 못했어요.'); }
    },
    'delete-photo': async () => {
      const p = findPost(view.id);
      const ph = p?.photos[view.i];
      if (!ph || p.uid !== me()) return;
      const rest = p.photos.filter((x) => x.id !== ph.id);
      // 사진만 있던 기록에서 마지막 사진을 지우면 빈 기록이 남지 않게 함께 지운다.
      const whole = !rest.length && !p.text && !p.words.length;
      if (!confirm(whole ? '마지막 사진이에요. 이 기록까지 함께 지울까요? 되돌릴 수 없어요.' : '이 사진을 지울까요? 되돌릴 수 없어요.')) return;
      try {
        if (whole) await store.removePost(p.id); else await store.editPost(p.id, { photos: rest });
        if (editor?.id === p.id) editor = null;
        if (rest.length) { view.i = Math.min(view.i, rest.length - 1); showPhoto(); } else viewer.close();
        if (whole && route().page === 'post') location.hash = '#/';
        toast('사진을 지웠어요.');
        await store.dropPhoto(ph.id);
      } catch (e) { fail(e, '사진을 지우지 못했어요.'); }
    },
    install: async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; render(); },
    export: async (el) => { el.disabled = true; try { await exportYear(el.dataset.y); } catch (e) { fail(e, '백업하지 못했어요.'); } el.disabled = false; },
    import: importBackup,
    reload: () => location.reload(),
    'sign-out': async () => { await alarm.stop(); await store.signOut(); location.reload(); },
  };

  document.addEventListener('click', (e) => {
    document.querySelectorAll('.menu[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; });
    if (rubbed && e.target.closest('[data-rub]')) { rubbed = false; return; }
    if (e.target.closest('#viewer a')) viewer.close();
    const el = e.target.closest('[data-act]');
    if (el) actions[el.dataset.act](el);
  });
  document.addEventListener('input', (e) => { saveDraft(); japanese.onInput(e.target); });
  document.addEventListener('change', (e) => { alarm.onChange(e.target); if (e.target.id === 'files') addFiles([...e.target.files]); if (e.target.id === 'face' && e.target.files[0]) changeFace(e.target.files[0]); });
  document.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'form') return submitPost(form);
    if (form.id === 'comment') {
      const text = form.elements.text.value.trim();
      if (!text) return;
      form.elements.text.value = '';
      store.comment(form.dataset.id, { id: newId(), uid: me(), text, at: Date.now() }).then(() => alarm.notify('comment', form.dataset.id)).catch((err) => fail(err, '댓글을 남기지 못했어요.'));
    }
    if (form.id === 'us') {
      const v = (n) => form.elements[n].value.trim();
      try { await store.mergeUs({ names: { [me()]: v('name') }, since: v('since'), trip: v('trip') }, true); alarm.sync(); render(); toast('저장했어요.'); } catch (err) { fail(err, '저장하지 못했어요.'); }
    }
    if (form.id === 'login') {
      const btn = form.querySelector('button');
      btn.disabled = true;
      try { await store.signIn(form.elements.email.value.trim(), form.elements.password.value); } catch (err) {
        console.error(err.code);
        btn.disabled = false;
        toast({
          'auth/network-request-failed': '인터넷에 연결한 뒤 다시 해 주세요.',
          'auth/too-many-requests': '여러 번 틀렸어요. 잠시 뒤 다시 해 주세요.',
          'auth/invalid-credential': '이메일이나 비밀번호가 맞지 않아요.',
        }[err.code] || '로그인하지 못했어요. Firebase 설정을 확인해 주세요.');
      }
    }
  });
  window.addEventListener('hashchange', () => {
    if (viewer.open) viewer.close();
    if (editor?.id && !editor.busy && route().page !== 'edit') editor = null; // 취소한 수정은 남기지 않는다
    render();
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  });
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (typeof e.data?.go !== 'string') return;
    const typing = ['write', 'edit'].includes(route().page) || japanese.inLesson();
    if (typing) toast('새 소식이 있어요. 피드에서 확인해 보세요.'); else location.hash = e.data.go;
  });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (route().page === 'us') render(); });

  // ---------- 시작 ----------
  function onData(data) {
    posts = data.posts.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    us = data.us;
    const first = !ready;
    ready = true;
    // 입력 중인 화면은 새 소식이 와도 다시 그리지 않는다.
    if (first) alarm.start();
    if (first || !['write', 'edit', 'us', 'japanese'].includes(route().page)) render();
  }
  function start() {
    ready = false;
    problem = '';
    render();
    if (store.user) {
      return store.watch(onData, (e) => { console.error(e); problem = e.code === 'permission-denied' ? 'denied' : 'load'; render(); });
    }
  }
  async function moveOldNotes() {
    const old = localStorage.getItem('jp-line-posts');
    if (!old || store.shared) return;
    for (const p of JSON.parse(old).map(cleanPost).filter(Boolean)) await store.savePost(p);
    localStorage.setItem('jp-line-posts-old', old);
    localStorage.removeItem('jp-line-posts');
  }
  (async () => {
    window.speechSynthesis?.getVoices();
    if (location.protocol.startsWith('http')) navigator.serviceWorker?.register('sw.js').catch(console.error);
    try {
      await store.init(start);
      await start();
      await moveOldNotes();
    } catch (e) { console.error(e); problem = 'load'; render(); }
  })();
})();
