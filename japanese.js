// 일본어 탭: 오늘의 표현, 회화집, 복습 카드
window.createJapanese = ({ esc, toast, today, dayNo, getPosts, collect, render }) => {
  const { PHRASES } = window;
  const LEARNED = '배운 표현';
  const all = Object.values(PHRASES).flat();
  const toWord = ([jp, , read, ko]) => ({ jp, read, ko });

  let mode = 'book';
  let category = Object.keys(PHRASES)[0];
  let deckName = null;
  let deck = [];
  let deckSize = 0;
  let flipped = false;

  const ja = (text, cls = 'jp') => `<span class="${cls}" lang="ja">${esc(text)}</span>`;
  const speakBtn = (jp) => `<button type="button" class="text" data-act="speak" data-jp="${esc(jp)}" aria-label="${esc(jp)} 발음 듣기">듣기</button>`;
  const wordList = (words) => `<ul class="words">${words.map((w) => `<li>
      <div><p>${ja(w.jp)}</p><p class="read">${esc(w.read)}</p><p>${esc(w.ko)}</p></div>
      <div class="tools">${w.jp ? speakBtn(w.jp) : ''}</div></li>`).join('')}</ul>`;

  function speak(jp) {
    const synth = window.speechSynthesis;
    if (!synth) return toast('이 브라우저는 음성 재생을 지원하지 않아요.');
    const voices = synth.getVoices();
    const voice = voices.find((v) => v.lang.replace('_', '-').startsWith('ja'));
    if (voices.length && !voice) return toast('기기에 일본어 음성이 없어요. 기기 설정에서 추가해 주세요.');
    synth.cancel();
    const u = new SpeechSynthesisUtterance(jp);
    u.lang = 'ja-JP';
    u.rate = 0.85;
    if (voice) u.voice = voice;
    synth.speak(u);
  }

  function startDeck(name) {
    const learned = [...new Map(getPosts().flatMap((p) => p.words || []).filter((w) => w.jp).map((w) => [w.jp, w])).values()];
    deckName = name || (learned.length ? LEARNED : Object.keys(PHRASES)[0]);
    deck = deckName === LEARNED ? learned : PHRASES[deckName].map(toWord);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    deckSize = deck.length;
    flipped = false;
  }

  const chips = (names, act, current, label) => `<div class="tabs" role="group" aria-label="${label}">${names.map((c) =>
    `<button data-act="${act}" data-c="${esc(c)}" aria-pressed="${c === current}">${esc(c)}</button>`).join('')}</div>`;

  function bookView() {
    const n = all.length;
    const p = all[((dayNo(today()) * 101) % n + n) % n];
    return `<section class="sign" aria-label="오늘의 표현">
        <div class="sign-body"><p class="meta">오늘의 표현</p>
          <h2 lang="ja">${esc(p[0])}</h2>
          ${p[1] !== p[0] ? `<p class="kana" lang="ja">${esc(p[1])}</p>` : ''}
          <p class="ko">${esc(p[3])}</p><p class="meta">${esc(p[2])}</p></div>
        <div class="band"></div>
        <div class="row center">${speakBtn(p[0])}<button class="text" data-act="collect" data-i="${all.indexOf(p)}">기록에 담기</button></div>
      </section>
      ${chips(Object.keys(PHRASES), 'category', category, '상황')}
      <ul class="words">${PHRASES[category].map((x) => `<li>
        <div><p>${ja(x[0])}</p>${x[1] !== x[0] ? `<p class="read" lang="ja">${esc(x[1])}</p>` : ''}<p class="read">${esc(x[2])}</p><p>${esc(x[3])}</p></div>
        <div class="tools">${speakBtn(x[0])}<button class="text" data-act="collect" data-i="${all.indexOf(x)}" aria-label="${esc(x[0])} 기록에 담기">담기</button></div></li>`).join('')}</ul>`;
  }

  function reviewView() {
    if (deckName === null) startDeck();
    const w = deck[0];
    let body;
    if (!deckSize) body = '<div class="empty"><p>올린 기록에 일본어 표현을 적으면 여기서 카드로 복습할 수 있어요.</p></div>';
    else if (!w) body = `<div class="empty"><p>${deckSize}개를 모두 외웠어요.</p><div class="row"><button class="btn main" data-act="deck" data-c="${esc(deckName)}">다시 하기</button></div></div>`;
    else {
      body = `<button class="card" data-act="flip">${ja(w.jp)}${flipped
        ? `<span class="ko">${esc(w.ko)}</span><span class="meta">${esc(w.read)}</span>` : '<span class="meta">눌러서 뜻 보기</span>'}</button>
        <div class="row under"><span class="meta">${deckSize}개 중 ${deck.length}개 남음</span><div class="row">${speakBtn(w.jp)}${flipped
          ? '<button class="btn" data-act="again">다시 볼래요</button><button class="btn main" data-act="known">외웠어요</button>' : ''}</div></div>`;
    }
    return chips([LEARNED, ...Object.keys(PHRASES)], 'deck', deckName, '카드 묶음') + body;
  }

  return {
    wordList,
    resetDeck: () => { deckName = null; },
    view: () => `<div class="head"><h1>일본어</h1><div class="switch" role="group" aria-label="보기">
        <button data-act="jp-mode" data-c="book" aria-pressed="${mode === 'book'}">회화집</button>
        <button data-act="jp-mode" data-c="review" aria-pressed="${mode === 'review'}">복습</button></div></div>
      ${mode === 'book' ? bookView() : reviewView()}`,
    actions: {
      speak: (el) => speak(el.dataset.jp),
      collect: (el) => collect(toWord(all[el.dataset.i])),
      'jp-mode': (el) => { mode = el.dataset.c; render(); },
      category: (el) => { category = el.dataset.c; render(); },
      deck: (el) => { startDeck(el.dataset.c); render(); },
      flip: () => { flipped = !flipped; render(); document.querySelector('.card').focus(); },
      again: () => { deck.push(deck.shift()); flipped = false; render(); },
      known: () => { deck.shift(); flipped = false; render(); },
    },
  };
};
