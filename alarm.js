// 휴대폰 알림. 보내는 서버 주소는 config.js 의 push 에 있고, 서버 코드는 push/ 폴더에 있다.
window.createAlarm = ({ esc, toast, fail, me, getUs }) => {
  const { store } = window;
  const server = window.CONFIG.push;
  const ON = 'sseudam-alarm';
  const enabled = !!server && store.shared;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let on = false;
  let busy = false;
  let note = ''; // 마지막으로 막힌 이유
  const recent = new Map();

  const prefs = () => ({ posts: true, reacts: true, study: true, days: true, hour: 21, ...getUs().alarm?.[me()] });

  async function call(path, body) {
    const token = await store.user.getIdToken();
    const res = await fetch(server + path, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`알림 서버 ${res.status}`);
    return res.json();
  }
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  async function currentSub() {
    const reg = await navigator.serviceWorker.getRegistration();
    return reg?.pushManager ? reg.pushManager.getSubscription() : null;
  }
  async function subscribe() {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => { setTimeout(no, 15_000, new Error('서비스 워커 준비 안 됨')); })]);
    const old = await reg.pushManager.getSubscription();
    if (old) return old;
    const { key } = await fetch(`${server}/key`).then((r) => r.json());
    const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  }
  // 공부 기록, 만난 날, 설정이 바뀌면 서버가 다시 읽게 한다. 사진과 글은 보내지 않는다.
  function sync(extra = {}) {
    if (!enabled || !store.user) return Promise.resolve();
    return call('/sync', { zone: zone(), ...extra });
  }
  const quietly = (p) => p.catch((e) => console.warn(e));

  async function start() {
    if (!enabled || !store.user) return;
    try {
      on = can && Notification.permission === 'granted' && localStorage.getItem(ON) === me();
      // 기기가 구독을 잃어버렸으면 조용히 다시 건다.
      const sub = on ? await subscribe() : null;
      await sync(sub ? { sub: sub.toJSON() } : {});
    } catch (e) { console.warn(e); }
  }
  function notify(kind, id) {
    if (!enabled || !navigator.onLine) return;
    // 쓰담은 여러 번 해도 10분에 한 번만 알린다.
    if (kind === 'pat') {
      if (Date.now() - (recent.get(id) || 0) < 600_000) return;
      recent.set(id, Date.now());
    }
    quietly(call('/notify', { kind, id }));
  }

  function view() {
    if (!enabled) return '';
    let body;
    if (iphone && !installed) body = '<p>아이폰은 홈 화면에 설치한 앱에서만 알림을 받을 수 있어요. 아래 방법으로 설치한 뒤 그 앱에서 켜 주세요.</p>';
    else if (!can) body = '<p>이 브라우저는 알림을 지원하지 않아요. 휴대폰에 설치한 앱에서 켜 주세요.</p>';
    else if (Notification.permission === 'denied') body = '<p>이 기기에서 알림이 막혀 있어요. 휴대폰 설정에서 쓰다듬고의 알림을 허용한 뒤 앱을 다시 열어 주세요.</p>';
    else if (!on) body = `<p>새 기록, 댓글과 쓰담, 공부 시간, 기념일을 알려 드려요.</p><button class="btn main" data-act="alarm-on" ${busy ? 'disabled' : ''}>${busy ? '켜는 중…' : '이 기기에서 알림 켜기'}</button>`;
    else {
      const p = prefs();
      const row = (k, t) => `<label class="check"><input type="checkbox" data-alarm="${k}" ${p[k] ? 'checked' : ''}><span>${t}</span></label>`;
      body = `${row('posts', '상대가 새 기록을 올렸을 때')}${row('reacts', '댓글이나 쓰담이 달렸을 때')}${row('study', '그날 일본어 공부를 안 했을 때')}
        <label class="hour">공부 알림 시간 <select data-alarm="hour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === p.hour ? 'selected' : ''}>${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시</option>`).join('')}</select></label>
        ${row('days', '기념일과 여행 날이 다가올 때')}
        <div class="row"><button class="btn" data-act="alarm-test">시험 알림 보내기</button><button class="text" data-act="alarm-off">이 기기에서 끄기</button></div>`;
    }
    return `<section class="box" id="alarm"><h2>알림</h2>${body}${note ? `<p class="why" role="alert">${esc(note)}</p>` : ''}</section>`;
  }
  const redraw = () => { const el = document.querySelector('#alarm'); if (el) el.outerHTML = view(); };

  return {
    start, sync: () => quietly(sync()), notify, view,
    onChange: async (el) => {
      const key = el.dataset?.alarm;
      if (!key) return;
      const value = key === 'hour' ? Number(el.value) : el.checked;
      try { await store.mergeUs({ alarm: { [me()]: { [key]: value } } }, true); await sync(); toast('알림 설정을 바꿨어요.'); } catch (e) { redraw(); fail(e, '알림 설정을 바꾸지 못했어요.'); }
    },
    actions: {
      'alarm-on': async () => {
        // 아이폰은 누른 직후에만 허락을 물을 수 있어서 가장 먼저 부른다.
        const asked = Notification.requestPermission();
        let step = '알림 허락 받기';
        busy = true;
        note = '';
        redraw();
        try {
          const answer = await asked;
          if (answer === 'granted') {
            step = '휴대폰 준비';
            const sub = await subscribe();
            step = '서버에 등록';
            await sync({ sub: sub.toJSON() });
            localStorage.setItem(ON, me());
            on = true;
            toast('이 기기에서 알림을 켰어요.');
          } else note = `알림이 허용되지 않았어요 (${answer}). 다시 누르고 ‘허용’을 골라 주세요.`;
        } catch (e) { console.error(e); note = `‘${step}’ 단계에서 멈췄어요. 이유: ${e.name || ''} ${e.message || e}`; }
        busy = false;
        redraw();
      },
      'alarm-off': async () => {
        try {
          const sub = await currentSub();
          if (sub) { await sync({ remove: sub.endpoint }); await sub.unsubscribe(); }
          localStorage.removeItem(ON);
          on = false;
          toast('이 기기에서 알림을 껐어요.');
        } catch (e) { fail(e, '알림을 끄지 못했어요.'); }
        redraw();
      },
      'alarm-test': async () => {
        note = '';
        try {
          const sub = await subscribe();
          await sync({ sub: sub.toJSON() });
          const { sent } = await call('/test', { sub: sub.toJSON() });
          if (sent.some((s) => s >= 200 && s < 300)) note = '알림을 보냈어요. 몇 초 안에 안 보이면 휴대폰의 방해 금지 모드와 알림 설정을 확인해 주세요.';
          else note = `알림 회사가 받아 주지 않았어요 (번호 ${sent.join(', ') || '없음'}). 이 기기에서 껐다가 다시 켜 주세요.`;
        } catch (e) { console.error(e); note = `시험 알림을 보내지 못했어요. 이유: ${e.name || ''} ${e.message || e}`; }
        redraw();
      },
    },
    // 로그아웃한 기기로는 알림이 가지 않게 한다.
    stop: async () => {
      if (!on) return;
      try { const sub = await currentSub(); if (sub) { await sync({ remove: sub.endpoint }); await sub.unsubscribe(); } } catch (e) { console.warn(e); }
      localStorage.removeItem(ON);
    },
  };
};
