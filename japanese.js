// 일본어 탭: 스테이지 게임, 복습, 표현 찾기
window.createJapanese = ({ esc, toast, today, dayNo, getPosts, collect, render, getStudy, saveStudy, avatar, partner, flameText }) => {
  const HEARTS = 5;
  const ICON = {
    sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>',
  };

  // ---------- 가나를 한글 발음으로 ----------
  const ROWS = {
    'あいうえお': '아이우에오', 'かきくけこ': '카키쿠케코', 'がぎぐげご': '가기구게고', 'さしすせそ': '사시스세소', 'ざじずぜぞ': '자지즈제조',
    'たちつてと': '타치츠테토', 'だぢづでど': '다지즈데도', 'なにぬねの': '나니누네노', 'はひふへほ': '하히후헤호', 'ばびぶべぼ': '바비부베보',
    'ぱぴぷぺぽ': '파피푸페포', 'まみむめも': '마미무메모', 'やゆよ': '야유요', 'らりるれろ': '라리루레로', 'わを': '와오',
  };
  const ONE = new Map(Object.entries(ROWS).flatMap(([a, b]) => [...a].map((c, i) => [c, b[i]])));
  const PAIR = new Map(Object.entries({
    き: '캬큐쿄', ぎ: '갸규교', し: '샤슈쇼', じ: '쟈쥬죠', ち: '챠츄쵸', に: '냐뉴뇨', ひ: '햐휴효', び: '뱌뷰뵤', ぴ: '퍄퓨표', み: '먀뮤묘', り: '랴류료',
  }).flatMap(([k, v]) => ['ゃ', 'ゅ', 'ょ'].map((s, i) => [k + s, v[i]])));
  Object.entries({ ふぁ: '파', ふぃ: '피', ふぇ: '페', ふぉ: '포', てぃ: '티', でぃ: '디', うぃ: '위', うぇ: '웨', しぇ: '셰', ちぇ: '체', じぇ: '제' }).forEach(([k, v]) => PAIR.set(k, v));
  const VOWEL = { a: 'あかがさざただなはばぱまやらわゃぁ', i: 'いきぎしじちにひびぴみり', u: 'うくぐすずつぬふぶぷむゆるゅ', e: 'えけげせぜてでねへべぺめれぇ', o: 'おこごそぞとどのほぼぽもよろょを' };
  const vowelOf = (c) => Object.keys(VOWEL).find((v) => VOWEL[v].includes(c));
  const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  // 받침: ㄱ1 ㄴ4 ㅁ16 ㅂ17 ㅅ19 ㅇ21
  const addFinal = (s, n) => (/[가-힣]$/.test(s) ? s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + n) : s);
  function readWord(raw) {
    const w = toHira(raw);
    let out = '';
    for (let i = 0; i < w.length; i++) {
      const c = w[i];
      const next = w[i + 1] || '';
      const prev = vowelOf(w[i - 1] || ' ');
      const kata = raw[i] !== c;
      if (i && i === w.length - 1 && c === 'は') out += '와';
      else if (PAIR.has(c + next)) { out += PAIR.get(c + next); i++; }
      else if (c === 'ん') out = addFinal(out, 'まみむめもばびぶべぼぱぴぷぺぽ'.includes(next) && next ? 16 : next && 'かきくけこがぎぐげご'.includes(next) ? 21 : 4);
      else if (c === 'っ') out = addFinal(out, 'かきくけこ'.includes(next) ? 1 : 'ぱぴぷぺぽ'.includes(next) ? 17 : 19);
      else if (c === 'ー') out += '-';
      else if (!kata && i && ((c === 'う' && (prev === 'o' || prev === 'u')) || (c === 'お' && prev === 'o') || (c === 'え' && prev === 'e')
        || (c === 'い' && prev === 'e' && !'てで'.includes(w[i - 1])))) out += '-';
      else out += ONE.get(c) || c;
    }
    return out;
  }
  const toRead = (kana) => kana.split(' ').map(readWord).join(' ');

  // ---------- 스테이지 ----------
  const chapters = window.COURSE.map((c) => {
    const stages = c.text.trim().split(/^# /m).filter(Boolean).map((block, i) => {
      const [name, ...lines] = block.trim().split('\n');
      const items = lines.map((l) => {
        const f = l.split('|');
        const kana = f.length === 3 ? f[1] : f[0];
        return { jp: f[0], kana, read: toRead(kana), ko: f[f.length - 1] };
      });
      return { id: `${c.id}-${i + 1}`, name, items };
    });
    const items = stages.flatMap((s) => s.items);
    stages.push({ id: `${c.id}-boss`, name: `${c.title} 도전`, items, boss: true });
    return { ...c, stages, items };
  });
  const toKata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const kanaChapters = [['hira', '히라가나', (s) => s], ['kata', '가타카나', toKata]].map(([id, title, fn]) => {
    const stages = window.KANA_STAGES.map(([name, chars], i) => ({
      id: `${id}-${i + 1}`, name: fn(name), free: true, kana: true,
      items: [...chars].map((c) => ({ jp: fn(c), kana: fn(c), read: '', ko: c === 'ん' ? '응 (받침)' : c === 'を' ? '오 (조사)' : ONE.get(c) })),
    }));
    return { id, title, stages, items: stages.flatMap((s) => s.items), free: true };
  });
  const everyChapter = [...chapters, ...kanaChapters];
  const road = chapters.flatMap((c) => c.stages);
  const all = chapters.flatMap((c) => c.items);
  const findStage = (id) => everyChapter.flatMap((c) => c.stages).find((s) => s.id === id);
  const chapterOf = (s) => everyChapter.find((c) => c.stages.includes(s));
  const starsOf = (id, study = getStudy()) => study.stars?.[id] || 0;
  const currentStage = (study) => road.find((s) => !starsOf(s.id, study));
  const unlocked = (s) => s.free || starsOf(s.id) || s === currentStage();

  let mode = 'road';
  let query = '';
  let L = null; // 진행 중인 수업

  // ---------- 듣기 ----------
  const synth = window.speechSynthesis;
  let silent = !synth;
  let speaking = null; // 크롬이 재생 중인 말을 지우지 않도록 잡아 둔다
  const voicesJa = () => (synth?.getVoices() || []).filter((v) => /^ja/i.test(v.lang));
  const voice = () => voicesJa().find((v) => v.localService) || voicesJa()[0];
  // 음성 목록이 비어 있는 기기도 실제로는 읽을 수 있어서, 확실히 없을 때만 숨긴다.
  const canHear = () => !silent && (voicesJa().length > 0 || synth.getVoices().length === 0);
  function speak(item) {
    if (!canHear()) return;
    if (synth.speaking || synth.pending) synth.cancel();
    const u = new SpeechSynthesisUtterance(item.jp);
    u.lang = 'ja-JP';
    u.rate = 0.85;
    const v = voice();
    if (v) u.voice = v;
    u.onerror = (e) => {
      if (['interrupted', 'canceled', 'not-allowed'].includes(e.error)) return;
      silent = true;
      toast('이 기기에서는 일본어를 읽어 줄 수 없어서 듣기를 숨길게요.');
      render();
    };
    speaking = u;
    synth.resume();
    synth.speak(u);
  }
  synth?.addEventListener?.('voiceschanged', () => { if (!L && location.hash.startsWith('#/japanese') && mode === 'road') render(); });

  const ja = (text, cls = 'jp') => `<span class="${cls}" lang="ja">${esc(text)}</span>`;
  const speakBtn = (jp, big) => (canHear() ? `<button type="button" class="sound${big ? ' big' : ''}" data-act="speak" data-jp="${esc(jp)}" aria-label="${big ? '다시 듣기' : `${esc(jp)} 듣기`}">${ICON.sound}${big ? '듣기' : ''}</button>` : '');
  const byJp = (jp) => all.find((x) => x.jp === jp) || { jp };
  const wordList = (words) => `<ul class="words">${words.map((w) => `<li>
      <div><p>${ja(w.jp)}</p><p class="read">${esc(w.read)}</p><p>${esc(w.ko)}</p></div>
      <div class="tools">${w.jp ? speakBtn(w.jp) : ''}</div></li>`).join('')}</ul>`;

  // ---------- 문제 만들기 ----------
  const shuffle = (list) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  function makeQuestion(item, type, pool) {
    const tokens = item.kana?.split(' ') || [];
    if (type === 'order' && tokens.length < 3) type = 'pick';
    if (type === 'listen' && !(canHear() && voice())) type = 'read';
    if (type === 'order') {
      let order = shuffle(tokens.map((_, i) => i));
      if (order.map((i) => tokens[i]).join() === tokens.join()) order = order.reverse();
      return { type, item, tokens, order, placed: [] };
    }
    // 뜻이나 소리가 같은 표현은 헷갈리는 보기가 되므로 뺀다.
    const used = [item];
    for (const x of [...shuffle(pool), ...shuffle(item.read || !pool.length ? all : [])]) {
      if (used.length === 4) break;
      if (used.every((u) => u.jp !== x.jp && u.ko !== x.ko && (u.kana || u.jp) !== (x.kana || x.jp))) used.push(x);
    }
    return { type, item, options: shuffle(used) };
  }
  function buildQueue(stage) {
    const pool = chapterOf(stage).items;
    if (stage.boss) {
      const kinds = ['read', 'pick', 'listen', 'order'];
      return shuffle(pool).slice(0, 15).map((x, i) => makeQuestion(x, kinds[i % 4], pool));
    }
    const first = shuffle(stage.items).map((x, i) => makeQuestion(x, i % 3 === 2 ? 'listen' : 'read', pool));
    const second = shuffle(stage.items).slice(0, 6).map((x) => makeQuestion(x, x.kana.split(' ').length > 2 ? 'order' : 'pick', pool));
    return [...first, ...second];
  }
  function learnedItems() {
    const mine = getPosts().flatMap((p) => p.words || []).filter((w) => w.jp && w.ko);
    const cleared = road.filter((s) => !s.boss && starsOf(s.id)).flatMap((s) => s.items);
    return [...new Map([...cleared, ...mine].map((x) => [x.jp, x])).values()];
  }
  function begin(next) {
    L = { i: 0, done: 0, mistakes: 0, hearts: HEARTS, missed: new Set(), fixed: new Set(), answer: null, ...next };
    L.total = L.queue.length;
    if (L.phase === 'learn') speak(L.stage.items[0]); else hearQuestion();
    render();
    window.scrollTo(0, 0);
  }
  function startStage(id) {
    const stage = findStage(id);
    if (!stage || !unlocked(stage)) return;
    begin({ stage, phase: stage.boss ? 'quiz' : 'learn', queue: buildQueue(stage) });
  }
  function startReview() {
    const pool = learnedItems();
    const weak = new Set(getStudy().weak || []);
    const picked = [...shuffle(pool.filter((x) => weak.has(x.jp))), ...shuffle(pool.filter((x) => !weak.has(x.jp)))].slice(0, 10);
    if (picked.length < 4) return;
    begin({ review: true, phase: 'quiz', hearts: Infinity, queue: shuffle(picked).map((x, i) => makeQuestion(x, ['read', 'pick', 'listen', 'order'][i % 4], pool)) });
  }
  const hearQuestion = () => { if (L.queue[0]?.type === 'listen') speak(L.queue[0].item); };

  function check(ok, pick) {
    const q = L.queue[0];
    L.answer = { ok, pick };
    if (ok) { L.done++; if (!L.missed.has(q.item.jp)) L.fixed.add(q.item.jp); } else {
      L.mistakes++;
      L.hearts--;
      L.missed.add(q.item.jp);
      L.fixed.delete(q.item.jp);
    }
    speak(q.item);
    render();
    document.querySelector('[data-act=quiz-next]')?.focus({ preventScroll: true });
  }
  function next() {
    const q = L.queue.shift();
    if (!L.answer.ok) L.queue.push({ ...q, ...(q.order ? { placed: [] } : { options: shuffle(q.options) }) });
    L.answer = null;
    if (L.hearts <= 0) { L.phase = 'fail'; render(); return; }
    if (!L.queue.length) { finish(); return; }
    hearQuestion();
    render();
  }
  function finish() {
    const before = getStudy();
    const now = today();
    const gap = before.date ? dayNo(now) - dayNo(before.date) : 99;
    const streak = gap === 0 ? before.streak : gap === 1 ? before.streak + 1 : 1;
    const patch = { last: Date.now(), date: now, streak, best: Math.max(before.best || 0, streak) };
    const weak = new Set(before.weak || []);
    if (!L.stage?.kana) { L.fixed.forEach((x) => weak.delete(x)); L.missed.forEach((x) => weak.add(x)); patch.weak = [...weak].slice(-60); }
    if (L.stage) {
      L.stars = L.mistakes === 0 ? 3 : L.mistakes <= 2 ? 2 : 1;
      patch.stars = { [L.stage.id]: Math.max(L.stars, starsOf(L.stage.id)) };
    }
    L.phase = 'end';
    L.streak = streak;
    L.grew = gap !== 0;
    saveStudy(patch);
    render();
    window.scrollTo(0, 0);
  }

  // ---------- 화면 ----------
  const starRow = (n) => `<span class="stars" role="img" aria-label="별 ${n}개">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}">★</i>`).join('')}</span>`;

  function roadView() {
    const study = getStudy();
    const cur = currentStage(study);
    const mate = partner();
    const mateStage = mate && currentStage(mate.study);
    const cleared = road.filter((s) => starsOf(s.id)).length;
    const stageRow = (s, n) => {
      const st = starsOf(s.id);
      const open = unlocked(s);
      return `<li><button class="stage${st ? ' done' : ''}${s === cur ? ' now' : ''}${s.boss ? ' boss' : ''}" data-act="stage" data-id="${s.id}" ${open ? '' : 'disabled'}>
        <b class="num" ${open ? '' : 'aria-label="잠김"'}>${open ? (s.boss ? '★' : n + 1) : ICON.lock}</b>
        <span class="name">${esc(s.name)}<small>${s.boss ? '이 장에서 15문제' : `${s.items.length}개`}</small></span>
        ${s === mateStage ? avatar(mate.uid, 'sm') : ''}${st ? starRow(st) : ''}</button></li>`;
    };
    const chapterView = (c) => {
      const got = c.stages.filter((s) => starsOf(s.id)).length;
      return `<details class="chapter" ${c.stages.includes(cur) ? 'open' : ''}><summary><span>${esc(c.title)}</span><span class="meta">${got}/${c.stages.length}</span></summary>
        <ol class="line">${c.stages.map(stageRow).join('')}</ol></details>`;
    };
    return `<section class="me-card">${avatar(study.uid, 'lg')}
        <div><h2>${flameText(study.uid)}</h2><p class="meta">${cleared}/${road.length} 스테이지${mate ? `, ${esc(mate.name)} ${road.filter((s) => starsOf(s.id, mate.study)).length}개` : ''}</p></div></section>
      ${cur ? `<button class="btn main wide" data-act="stage" data-id="${cur.id}">${cleared ? '이어서 하기' : '시작하기'}: ${esc(cur.name)}</button>` : '<p class="empty">모든 스테이지를 깼어요. 복습으로 불꽃을 이어 가세요.</p>'}
      ${canHear() ? '' : '<p class="meta note">이 기기에는 일본어 음성이 없어서 듣기를 숨겼어요. 기기 설정의 음성 변환(TTS)에서 일본어를 추가하면 다시 나와요.</p>'}
      ${chapters.map(chapterView).join('')}
      <h2 class="part">글자 익히기</h2><p class="meta">본편과 상관없이 아무 때나 해도 돼요.</p>
      ${kanaChapters.map(chapterView).join('')}`;
  }

  function reviewView() {
    const pool = learnedItems();
    const weak = (getStudy().weak || []).map((jp) => pool.find((x) => x.jp === jp)).filter(Boolean);
    if (pool.length < 4) return '<div class="empty"><p>스테이지를 하나 깨면 배운 표현을 여기서 복습할 수 있어요.</p></div>';
    return `<div class="empty"><h2>배운 표현 ${pool.length}개</h2><p>틀렸던 표현부터 10문제를 풀어요. 복습만 해도 불꽃이 이어져요.</p>
      <div class="row"><button class="btn main" data-act="review">복습 시작</button></div></div>
      ${weak.length ? `<h2 class="part">자주 틀리는 표현</h2>${wordList(weak.slice(-20).reverse())}` : ''}`;
  }

  const bookItem = (x) => `<li><div><p>${ja(x.jp)}</p>${x.kana.replace(/ /g, '') !== x.jp ? `<p class="read" lang="ja">${esc(x.kana)}</p>` : ''}<p class="read">${esc(x.read)}</p><p>${esc(x.ko)}</p></div>
      <div class="tools">${speakBtn(x.jp)}<button class="text" data-act="collect" data-i="${all.indexOf(x)}" aria-label="${esc(x.jp)} 기록에 담기">담기</button></div></li>`;
  function bookList() {
    const q = query.trim().toLowerCase().replace(/ /g, '');
    if (!q) return chapters.map((c) => `<details class="chapter"><summary><span>${esc(c.title)}</span><span class="meta">${c.items.length}개</span></summary><ul class="words">${c.items.map(bookItem).join('')}</ul></details>`).join('');
    const hit = all.filter((x) => [x.jp, x.kana, x.read, x.ko].some((v) => v.toLowerCase().replace(/ /g, '').includes(q)));
    return hit.length ? `<ul class="words">${hit.slice(0, 60).map(bookItem).join('')}</ul>` : '<p class="empty">찾는 표현이 없어요. 더 짧은 말로 찾아보세요.</p>';
  }
  const bookView = () => `<input id="jp-search" type="search" autocomplete="off" aria-label="표현 찾기" placeholder="한국어나 일본어로 찾기 (예: 화장실)" value="${esc(query)}"><div id="jp-book">${bookList()}</div>`;

  function learnView() {
    const x = L.stage.items[L.i];
    const last = L.i === L.stage.items.length - 1;
    return `<div class="teach"><p class="big" lang="ja">${esc(x.jp)}</p>
        ${x.kana.replace(/ /g, '') !== x.jp ? `<p class="kana" lang="ja">${esc(x.kana)}</p>` : ''}
        ${x.read ? `<p class="say">${esc(x.read)}</p>` : ''}<p class="mean">${esc(x.ko)}</p>${speakBtn(x.jp, true)}</div>
      <div class="foot"><button class="btn main wide" data-act="learn-next">${last ? '문제 풀기' : '다음'}</button>
        <div class="row between">${L.i ? '<button class="text" data-act="learn-prev">이전</button>' : '<span></span>'}${last ? '' : '<button class="text" data-act="learn-skip">바로 문제 풀기</button>'}</div></div>`;
  }
  function quizView() {
    const q = L.queue[0];
    const { item } = q;
    const a = L.answer;
    const ask = { read: L.stage?.kana ? '어떻게 읽을까요?' : '무슨 뜻일까요?', pick: L.stage?.kana ? '어떤 글자일까요?' : '일본어로 뭘까요?', listen: '듣고 뜻을 고르세요', order: '순서대로 눌러 문장을 만드세요' }[q.type];
    const prompt = {
      read: `<p class="big" lang="ja">${esc(item.jp)}</p>${item.read ? `<p class="say">${esc(item.read)}</p>` : ''}`,
      pick: `<p class="mean">${esc(item.ko)}</p>`,
      listen: speakBtn(item.jp, true),
      order: `<p class="mean">${esc(item.ko)}</p>`,
    }[q.type];
    let body;
    if (q.type === 'order') {
      const tile = (i, act) => `<button class="tile" data-act="${act}" data-i="${i}" ${a ? 'disabled' : ''}><span lang="ja">${esc(q.tokens[i])}</span><small>${esc(toRead(q.tokens[i]))}</small></button>`;
      body = `<div class="slots" aria-label="만든 문장">${q.placed.map((i) => tile(i, 'unplace')).join('')}</div>
        <div class="tiles">${q.order.filter((i) => !q.placed.includes(i)).map((i) => tile(i, 'place')).join('')}</div>`;
    } else {
      body = `<div class="options">${q.options.map((o, i) => {
        const state = !a ? '' : o === item ? ' right' : a.pick === i ? ' wrong' : '';
        return `<button class="option${state}" data-act="pick" data-i="${i}" ${a ? 'disabled' : ''}>${q.type === 'pick' ? `${ja(o.jp)}${o.read ? `<small>${esc(o.read)}</small>` : ''}` : esc(o.ko)}</button>`;
      }).join('')}</div>`;
    }
    const foot = a ? `<div class="result ${a.ok ? 'good' : 'bad'}" role="status"><h2>${a.ok ? '맞았어요' : '아쉬워요'}</h2>
        <p>${ja(item.jp)}${item.read ? ` <span class="read">${esc(item.read)}</span>` : ''}</p><p>${esc(item.ko)}</p>${speakBtn(item.jp)}</div>
        <button class="btn main wide" data-act="quiz-next">다음</button>`
      : q.type === 'order' ? `<button class="btn main wide" data-act="check" ${q.placed.length < q.tokens.length ? 'disabled' : ''}>확인</button>` : '';
    return `<h1 class="ask">${ask}</h1><div class="prompt">${prompt}</div>${body}<div class="foot">${foot}</div>`;
  }
  function endView() {
    if (L.phase === 'fail') {
      return `<div class="finish"><h1>하트를 다 썼어요</h1><p>틀린 표현 ${L.missed.size}개를 한 번 더 보고 다시 도전해 봐요.</p>
        ${wordList(chapterOf(L.stage).items.filter((x) => L.missed.has(x.jp)))}
        <button class="btn main wide" data-act="stage" data-id="${L.stage.id}">다시 도전하기</button><button class="text" data-act="quit">목록으로</button></div>`;
    }
    const uid = getStudy().uid;
    const following = L.stage && !L.stage.free && currentStage();
    const left = L.streak < 3 ? 3 - L.streak : L.streak < 7 ? 7 - L.streak : 0;
    return `<div class="finish">${avatar(uid, 'xl')}
      <h1>${L.review ? '복습을 마쳤어요' : `${esc(L.stage.name)} 통과`}</h1>${L.stars ? starRow(L.stars) : ''}
      <p class="streak">${L.streak}일 연속 공부${L.grew && L.streak > 1 ? ', 불꽃을 이어 갔어요' : ''}</p>
      <p class="meta">${left ? `${left}일만 더 이어 가면 테두리 불꽃이 커져요.` : '가장 큰 불꽃이에요. 하루만 쉬지 않으면 계속 타올라요.'}</p>
      ${following ? `<button class="btn main wide" data-act="stage" data-id="${following.id}">다음: ${esc(following.name)}</button>` : ''}
      <button class="${following ? 'text' : 'btn main wide'}" data-act="quit">목록으로</button></div>`;
  }
  function lessonView() {
    if (L.phase === 'end' || L.phase === 'fail') return endView();
    const pct = L.phase === 'learn' ? ((L.i + 1) / L.stage.items.length) * 100 : (L.done / L.total) * 100;
    return `<div class="lesson-top"><button class="text" data-act="quit">그만하기</button>
        <div class="progress" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="${L.phase === 'learn' ? '배우기' : '문제 풀기'}"><i style="width:${pct}%"></i></div>
        ${L.phase === 'quiz' && L.hearts !== Infinity ? `<span class="hearts" role="img" aria-label="하트 ${L.hearts}개">♥ ${L.hearts}</span>` : ''}</div>
      ${L.phase === 'learn' ? learnView() : quizView()}`;
  }

  const keepFocus = (act, sel) => { act(); render(); document.querySelector(sel)?.focus({ preventScroll: true }); };
  return {
    wordList,
    inLesson: () => !!L,
    view: () => (L ? `<div class="lesson">${lessonView()}</div>` : `<div class="head"><h1>일본어</h1><div class="switch" role="group" aria-label="보기">
        ${[['road', '스테이지'], ['review', '복습'], ['book', '찾기']].map(([k, t]) => `<button data-act="jp-mode" data-c="${k}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div></div>
      ${{ road: roadView, review: reviewView, book: bookView }[mode]()}`),
    onInput: (el) => { if (el.id === 'jp-search') { query = el.value; document.querySelector('#jp-book').innerHTML = bookList(); } },
    actions: {
      speak: (el) => speak(byJp(el.dataset.jp)),
      collect: (el) => { const { jp, read, ko } = all[el.dataset.i]; collect({ jp, read, ko }); },
      'jp-mode': (el) => { mode = el.dataset.c; render(); },
      stage: (el) => startStage(el.dataset.id),
      review: startReview,
      quit: () => {
        if (L.phase === 'quiz' && L.done && !confirm('지금 그만두면 이번 스테이지는 처음부터 다시 해야 해요. 그만할까요?')) return;
        synth?.cancel();
        L = null;
        render();
        document.querySelector('.stage.now')?.scrollIntoView({ block: 'center' });
      },
      'learn-next': () => {
        if (L.i < L.stage.items.length - 1) { L.i++; speak(L.stage.items[L.i]); } else { L.phase = 'quiz'; synth?.cancel(); hearQuestion(); }
        render();
        document.querySelector('[data-act=learn-next]')?.focus({ preventScroll: true });
      },
      'learn-prev': () => { L.i--; speak(L.stage.items[L.i]); render(); },
      'learn-skip': () => { L.phase = 'quiz'; hearQuestion(); render(); },
      pick: (el) => { const q = L.queue[0]; const i = +el.dataset.i; check(q.options[i] === q.item, i); },
      place: (el) => keepFocus(() => L.queue[0].placed.push(+el.dataset.i), '.tiles button, [data-act=check]'),
      unplace: (el) => keepFocus(() => { const q = L.queue[0]; q.placed = q.placed.filter((i) => i !== +el.dataset.i); }, '.tiles button'),
      check: () => { const q = L.queue[0]; check(q.placed.map((i) => q.tokens[i]).join(' ') === q.tokens.join(' ')); },
      'quiz-next': next,
    },
  };
};
