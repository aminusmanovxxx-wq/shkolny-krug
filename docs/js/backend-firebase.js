// Настоящий сервер: Firebase Authentication + Cloud Firestore.
// Библиотеки грузятся с CDN Google только в боевом режиме.
const V = "10.12.2";
const base = `https://www.gstatic.com/firebasejs/${V}/`;

export async function createFirebaseBackend(cfg) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(base + "firebase-app.js"),
    import(base + "firebase-auth.js"),
    import(base + "firebase-firestore.js"),
  ]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  const fs = F.getFirestore(app);

  const docRef = (path) => F.doc(fs, ...path.split("/"));
  const colRef = (path) => F.collection(fs, ...path.split("/"));
  const strip = (snap) => ({ id: snap.id, ...snap.data() });

  return {
    mode: "firebase",

    onAuth(cb) {
      return A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null));
    },
    async signUp(email, password) {
      const r = await A.createUserWithEmailAndPassword(auth, email, password);
      return { uid: r.user.uid };
    },
    async signIn(email, password) {
      const r = await A.signInWithEmailAndPassword(auth, email, password);
      return { uid: r.user.uid };
    },
    signOut: () => A.signOut(auth),

    // Удалить текущий аккаунт (если регистрация не удалась, например неверный код)
    async deleteAccount() {
      if (auth.currentUser) await A.deleteUser(auth.currentUser);
    },

    async get(path) {
      const s = await F.getDoc(docRef(path));
      return s.exists() ? strip(s) : null;
    },
    async list(col) {
      const s = await F.getDocs(colRef(col));
      return s.docs.map(strip);
    },
    // Атомарная пачка: [{type:'set'|'merge'|'del', path, data}]
    async batch(ops) {
      const b = F.writeBatch(fs);
      for (const o of ops) {
        if (o.type === "del") b.delete(docRef(o.path));
        else if (o.type === "merge") b.set(docRef(o.path), o.data, { merge: true });
        else b.set(docRef(o.path), o.data);
      }
      await b.commit();
    },
    set: (path, data) => F.setDoc(docRef(path), data),
    merge: (path, patch) => F.setDoc(docRef(path), patch, { merge: true }),
    async add(col, data) {
      const r = await F.addDoc(colRef(col), data);
      return r.id;
    },
    del: (path) => F.deleteDoc(docRef(path)),

    watchDoc(path, cb) {
      return F.onSnapshot(
        docRef(path),
        (s) => cb(s.exists() ? strip(s) : null),
        (err) => cb(null, err)
      );
    },
    watchCol(col, cb, opts = {}) {
      let q = colRef(col);
      if (opts.where) q = F.query(q, F.where(...opts.where));
      return F.onSnapshot(
        q,
        (s) => cb(s.docs.map(strip)),
        (err) => cb([], err)
      );
    },
  };
}