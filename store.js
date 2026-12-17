// 저장소. firebase 설정이 있으면 둘이 함께 쓰는 저장소, 없으면 이 기기에만 저장.
// 두 저장소는 같은 함수를 가진다.
(() => {
  const VERSION = '12.8.0';
  const KINDS = ['photos', 'thumbs'];

  // ---------- 이 기기에만 저장 (IndexedDB) ----------
  const local = {
    shared: false,
    user: { uid: 'me' },
    async init() {
      this.db = await new Promise((ok, no) => {
        const req = indexedDB.open('sseudadeumgo', 1);
        req.onupgradeneeded = () => ['posts', 'photos', 'thumbs', 'meta'].forEach((s) => req.result.createObjectStore(s));
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      navigator.storage?.persist?.().catch(() => {});
    },
    run(name, mode, fn) {
      return new Promise((ok, no) => {
        const tx = this.db.transaction(name, mode);
        const req = fn(tx.objectStore(name));
        tx.oncomplete = () => ok(req.result);
        tx.onerror = tx.onabort = () => no(tx.error);
      });
    },
    watch(onData) { this.onData = onData; return this.emit(); },
    async emit() {
      const posts = await this.run('posts', 'readonly', (s) => s.getAll());
      const us = await this.run('meta', 'readonly', (s) => s.get('us'));
      this.onData({ posts, us: us || {} });
    },
    async change(id, fn) {
      await new Promise((ok, no) => {
        const tx = this.db.transaction('posts', 'readwrite');
        const s = tx.objectStore('posts');
        s.get(id).onsuccess = (e) => { const p = e.target.result; if (p) { fn(p); s.put(p, id); } };
        tx.oncomplete = ok;
        tx.onerror = tx.onabort = () => no(tx.error);
      });
      await this.emit();
    },
    async putPhoto(id, full, thumb) {
      await this.run('photos', 'readwrite', (s) => s.put(full, id));
      await this.run('thumbs', 'readwrite', (s) => s.put(thumb, id));
    },
    photo(id, kind) { return this.run(kind, 'readonly', (s) => s.get(id)); },
    async dropPhoto(id) { for (const k of KINDS) await this.run(k, 'readwrite', (s) => s.delete(id)); },
    async savePost(post) { await this.run('posts', 'readwrite', (s) => s.put(post, post.id)); await this.emit(); },
    async editPost(id, fields) { await this.change(id, (p) => Object.assign(p, fields)); },
    async removePost(id) { await this.run('posts', 'readwrite', (s) => s.delete(id)); await this.emit(); },
    pat(id, n) { return this.change(id, (p) => { p.pats.me = (p.pats.me || 0) + n; }); },
    comment(id, c) { return this.change(id, (p) => { p.comments.push(c); }); },
    uncomment(id, c) { return this.change(id, (p) => { p.comments = p.comments.filter((x) => x.id !== c.id); }); },
    // 바뀐 칸만 합친다. 공부 기록이 이름이나 사진을 덮어쓰지 않게.
    async mergeUs(patch) {
      const merge = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k,
        !(k in b) ? a[k] : b[k]?.constructor === Object ? merge(a[k] || {}, b[k]) : b[k]]));
      const old = await this.run('meta', 'readonly', (s) => s.get('us'));
      await this.run('meta', 'readwrite', (s) => s.put(merge(old || {}, patch), 'us'));
      await this.emit();
    },
  };

  // ---------- 둘이 함께 저장 (Firebase) ----------
  const needOnline = () => { if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' }); };
  const cloud = {
    shared: true,
    user: null,
    async init(onUser) {
      const [app, auth, fs] = await Promise.all(['app', 'auth', 'firestore'].map(
        (n) => import(`https://www.gstatic.com/firebasejs/${VERSION}/firebase-${n}.js`)));
      const instance = app.initializeApp(window.CONFIG.firebase);
      this.fs = fs;
      this.authLib = auth;
      // 한 번 본 글과 사진은 기기에 보관해서 오프라인에서도 보이고 무료 사용량도 아낀다.
      this.db = fs.initializeFirestore(instance, {
        localCache: fs.persistentLocalCache({
          cacheSizeBytes: 400 * 1024 * 1024,
          tabManager: fs.persistentMultipleTabManager(),
        }),
      });
      this.auth = auth.getAuth(instance);
      await this.auth.authStateReady();
      this.user = this.auth.currentUser;
      let uid = this.user?.uid;
      auth.onAuthStateChanged(this.auth, (user) => {
        this.user = user;
        if (user?.uid !== uid) { uid = user?.uid; onUser(); }
      });
    },
    ref(...path) { return this.fs.doc(this.db, ...path); },
    watch(onData, onError) {
      this.stop?.();
      let posts; let us;
      const send = () => { if (posts && us) onData({ posts, us }); };
      const a = this.fs.onSnapshot(this.fs.collection(this.db, 'posts'), (s) => {
        posts = s.docs.map((d) => ({ ...d.data(), id: d.id })); send();
      }, onError);
      const b = this.fs.onSnapshot(this.ref('meta', 'us'), (s) => { us = s.data() || {}; send(); }, onError);
      this.stop = () => { a(); b(); };
    },
    async putPhoto(id, full, thumb) {
      needOnline();
      for (const [kind, blob] of [['photos', full], ['thumbs', thumb]]) {
        const data = this.fs.Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer()));
        await this.fs.setDoc(this.ref(kind, id), { data });
      }
    },
    async photo(id, kind) {
      const ref = this.ref(kind, id);
      let snap;
      // 사진은 바뀌지 않으므로 기기에 있으면 서버에 묻지 않는다.
      try { snap = await this.fs.getDocFromCache(ref); } catch { /* 아직 받은 적 없음 */ }
      if (!snap?.exists()) snap = await this.fs.getDoc(ref);
      return snap.exists() ? new Blob([snap.data().data.toUint8Array()], { type: 'image/jpeg' }) : undefined;
    },
    async dropPhoto(id) { for (const k of KINDS) await this.fs.deleteDoc(this.ref(k, id)); },
    async savePost({ id, ...data }) { needOnline(); await this.fs.setDoc(this.ref('posts', id), data); },
    async editPost(id, fields) { needOnline(); await this.fs.updateDoc(this.ref('posts', id), fields); },
    async removePost(id) { needOnline(); await this.fs.deleteDoc(this.ref('posts', id)); },
    pat(id, n) { return this.fs.updateDoc(this.ref('posts', id), { [`pats.${this.user.uid}`]: this.fs.increment(n) }); },
    comment(id, c) { return this.fs.updateDoc(this.ref('posts', id), { comments: this.fs.arrayUnion(c) }); },
    uncomment(id, c) { return this.fs.updateDoc(this.ref('posts', id), { comments: this.fs.arrayRemove(c) }); },
    // 공부 기록은 오프라인이어도 기기에 쌓였다가 연결되면 올라간다.
    async mergeUs(patch, online) {
      if (online) needOnline();
      await this.fs.setDoc(this.ref('meta', 'us'), patch, { merge: true });
    },
    signIn(email, password) { return this.authLib.signInWithEmailAndPassword(this.auth, email, password); },
    async signOut() { this.stop?.(); await this.authLib.signOut(this.auth); },
  };

  window.store = window.CONFIG.firebase ? cloud : local;
})();
