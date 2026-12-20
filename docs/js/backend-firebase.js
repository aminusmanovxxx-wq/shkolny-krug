// Настоящий сервер: Firebase Authentication + Cloud Firestore.
// Библиотеки грузятся с CDN Google только в боевом режиме.
const V = "10.12.2";
const base = `https://www.gstatic.com/firebasejs/${V}/`;
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const MAX_PPTX_BYTES = 15 * 1024 * 1024;
const FILE_CHUNK_BYTES = 360 * 1024;

function encodeBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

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

    // PPTX-файлы хранятся частями в Cloud Firestore, без отдельного Storage bucket.
    // Один файл — до 15 MiB; каждая часть существенно меньше лимита документа Firestore.
    async uploadLibraryFile(file, details = {}) {
      if (!auth.currentUser) throw new Error("Сначала войдите в аккаунт");
      const fileName = String(file && file.name || "").trim();
      if (!/\\.pptx$/i.test(fileName)) throw new Error("Можно загружать только файлы .pptx");
      if (!file.size || file.size > MAX_PPTX_BYTES) throw new Error("Размер PPTX должен быть не больше 15 МБ");

      const ref = F.doc(colRef("libraryFiles"));
      const count = Math.ceil(file.size / FILE_CHUNK_BYTES);
      const encoded = [];
      try {
        for (let i = 0; i < count; i++) {
          const part = new Uint8Array(await file.slice(i * FILE_CHUNK_BYTES, Math.min((i + 1) * FILE_CHUNK_BYTES, file.size)).arrayBuffer());
          encoded.push(encodeBase64(part));
        }

        for (let start = 0; start < encoded.length; start += 400) {
          const batch = F.writeBatch(fs);
          for (let i = start; i < Math.min(start + 400, encoded.length); i++) {
            const chunkId = String(i).padStart(4, "0");
            batch.set(docRef(`libraryFiles/${ref.id}/chunks/${chunkId}`), { index: i, data: encoded[i] });
          }
          await batch.commit();
        }

        const meta = {
          title: String(details.title || fileName.replace(/\\.pptx$/i, "")).trim().slice(0, 120) || "Презентация",
          fileName: fileName.slice(0, 180),
          subject: String(details.subject || "").trim().slice(0, 60),
          grades: String(details.grades || "").trim().slice(0, 20),
          size: file.size,
          contentType: PPTX_MIME,
          chunkCount: count,
          uploadedAt: Date.now(),
          uploadedBy: auth.currentUser.uid,
        };
        await F.setDoc(ref, meta); // Метаданные публикуются только после сохранения всех частей.
        return { id: ref.id, ...meta };
      } catch (error) {
        // Удаляем все возможные части, если загрузка оборвалась до публикации метаданных.
        for (let start = 0; start < count; start += 400) {
          const batch = F.writeBatch(fs);
          for (let i = start; i < Math.min(start + 400, count); i++) {
            batch.delete(docRef(`libraryFiles/${ref.id}/chunks/${String(i).padStart(4, "0")}`));
          }
          try { await batch.commit(); } catch {}
        }
        throw error;
      }
    },

    async getLibraryFileBlob(id) {
      const metaSnap = await F.getDoc(docRef("libraryFiles/" + id));
      if (!metaSnap.exists()) throw new Error("Файл больше не найден в библиотеке");
      const meta = metaSnap.data();
      const snap = await F.getDocs(colRef("libraryFiles/" + id + "/chunks"));
      if (snap.size !== meta.chunkCount) throw new Error("Не все части презентации доступны");
      const chunks = snap.docs.map((d) => d.data()).sort((a, b) => a.index - b.index);
      const result = new Uint8Array(meta.size);
      let offset = 0;
      for (const chunk of chunks) {
        const part = decodeBase64(chunk.data);
        if (offset + part.length > result.length) throw new Error("Повреждён файл презентации");
        result.set(part, offset);
        offset += part.length;
      }
      if (offset !== meta.size) throw new Error("Размер собранной презентации не совпадает с оригиналом");
      return new Blob([result], { type: meta.contentType || PPTX_MIME });
    },

    async deleteLibraryFile(id) {
      const snap = await F.getDocs(colRef("libraryFiles/" + id + "/chunks"));
      for (let start = 0; start < snap.docs.length; start += 400) {
        const batch = F.writeBatch(fs);
        for (const d of snap.docs.slice(start, start + 400)) batch.delete(d.ref);
        await batch.commit();
      }
      await F.deleteDoc(docRef("libraryFiles/" + id));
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