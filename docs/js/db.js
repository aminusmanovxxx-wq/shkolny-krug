// Единый интерфейс облачного сервера.
// В опубликованной версии обязателен Firebase Authentication + Cloud Firestore.
//
// Интерфейс:
//   mode, onAuth(cb), signUp, signIn, signOut, deleteAccount()
//   get(path), list(col), set(path,data), merge(path,patch), add(col,data), del(path)
//   batch([{type:"set"|"merge"|"del", path, data}])  — атомарно
//   watchDoc(path, cb(data|null, err)) -> unsub
//   watchCol(col, cb(list, err), {where:[field,'==',value]}) -> unsub
import { FIREBASE_CONFIG } from "./config.js";

export async function createBackend() {
  if (!FIREBASE_CONFIG.apiKey || !FIREBASE_CONFIG.projectId) {
    throw new Error("Firebase is not configured. Check docs/js/config.js.");
  }
  const { createFirebaseBackend } = await import("./backend-firebase.js");
  return createFirebaseBackend(FIREBASE_CONFIG);
}

[executed on device: DESKTOP-763GRSI (d29967d4-b096-4078-bd20-49ea9654116c)]