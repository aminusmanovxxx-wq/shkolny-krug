// Мелкие помощники. Весь пользовательский текст попадает в DOM только
// через textContent/createTextNode — внедрить разметку нельзя.

export const $ = (s, r = document) => r.querySelector(s);

function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "for") el.htmlFor = v;
    else if (k === "list" || k === "form" || k.includes("-")) el.setAttribute(k, v === true ? "" : v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, kids);
  return el;
}

// Только для СТАТИЧНЫХ доверенных строк (иконки), не для данных пользователей.
export function svg(str) {
  const t = document.createElement("template");
  t.innerHTML = str.trim();
  return t.content.firstChild;
}

export function toast(msg, kind = "info") {
  let box = document.getElementById("toasts");
  if (!box) {
    box = h("div", { id: "toasts", "aria-live": "polite" });
    document.body.append(box);
  }
  const t = h("div", { class: "toast " + kind }, msg);
  box.append(t);
  requestAnimationFrame(() => t.classList.add("in"));
  setTimeout(() => {
    t.classList.remove("in");
    setTimeout(() => t.remove(), 350);
  }, kind === "error" ? 5200 : 3200);
}

export function mapError(e) {
  const c = (e && (e.code || "")) + "";
  const map = {
    "auth/invalid-credential": "Неверная почта или пароль",
    "auth/wrong-password": "Неверная почта или пароль",
    "auth/user-not-found": "Неверная почта или пароль",
    "auth/email-already-in-use": "Эта почта уже зарегистрирована — войдите",
    "auth/weak-password": "Пароль слишком короткий (минимум 6 символов)",
    "auth/invalid-email": "Некорректная почта",
    "auth/too-many-requests": "Слишком много попыток, подождите минуту",
    "auth/network-request-failed": "Нет связи с сервером",
    "permission-denied": "Нет доступа к этому действию",
    "unavailable": "Нет связи с сервером",
  };
  for (const k in map) if (c.includes(k)) return map[k];
  return (e && e.message) || "Что-то пошло не так";
}

// Выполнить действие по кнопке: блокируем, ловим ошибки, показываем тост.
export async function run(btn, fn) {
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    toast(mapError(e), "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

export const CLS_RE = /^(1[01]|[1-9])[А-ЯA-Z]?$/;
export const normCls = (s) => (s || "").trim().toUpperCase().replace(/\s+/g, "");

// target: "all" | "7" (все седьмые) | "7А"
export function matchesClass(target, cls) {
  const t = normCls(target);
  const c = normCls(cls);
  if (!t || t === "ALL" || t === "ВСЕ") return true;
  if (/^\d+$/.test(t)) return ((c.match(/^\d+/) || [""])[0]) === t;
  return c === t;
}

export function targetLabel(t) {
  const x = normCls(t);
  if (!x || x === "ALL" || x === "ВСЕ") return "Все классы";
  return /^\d+$/.test(x) ? x + "-е классы" : x + " класс";
}

export function fmtDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

export function fileSafe(s) {
  return (s || "file").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().replace(/\s+/g, " ").slice(0, 80) || "file";
}

export async function download(blob, name) {
  // внутри окон-артефактов скачивание идёт через разрешённую платформой возможность
  try {
    const d = window.claude && (await window.claude.use("downloads"));
    if (d) {
      await d.save({ filename: name, data: blob });
      return;
    }
  } catch (e) {
    if (e && e.code === "declined") return;
  }
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1500);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h("textarea", { value: text, style: { position: "fixed", opacity: "0" } });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

// Модальное окно. body — Node; resolve(true|false)
export function modal(title, body, okText = "Готово", cancelText = "Отмена") {
  return new Promise((resolve) => {
    const d = h("dialog", { class: "dlg" });
    const form = h(
      "form",
      { method: "dialog" },
      h("h3", {}, title),
      body,
      h("div", { class: "row end" },
        cancelText ? h("button", { class: "btn ghost", value: "no" }, cancelText) : null,
        h("button", { class: "btn", value: "yes" }, okText))
    );
    d.append(form);
    d.addEventListener("close", () => {
      resolve(d.returnValue === "yes");
      d.remove();
    });
    document.body.append(d);
    d.showModal();
  });
}

export const confirmBox = (text) => modal("Подтвердите", h("p", { class: "muted" }, text), "Да", "Отмена");

// Группа подписок, которую можно очистить целиком (для перерисовки списков).
export function subGroup() {
  const list = [];
  return {
    add(u) {
      list.push(u);
      return u;
    },
    clear() {
      while (list.length) {
        try {
          list.pop()();
        } catch {}
      }
    },
  };
}

// Перерисовывать список по снимкам, но не стирать поле, в котором человек печатает.
export function liveList(container, render) {
  let last = null;
  let pending = false;
  const paint = () => {
    pending = false;
    container.replaceChildren(...[render(last)].flat(Infinity).filter((x) => x != null && x !== false));
  };
  container.addEventListener("focusout", () => {
    if (pending) setTimeout(() => {
      if (pending && !container.contains(document.activeElement)) paint();
    }, 60);
  });
  return (data) => {
    last = data;
    const a = document.activeElement;
    if (a && container.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
      pending = true;
      return;
    }
    paint();
  };
}

const barMemory = new Map();
export function bars(options, counts, total, highlight = -1, key = null) {
  return h("div", { class: "bars" },
    options.map((o, i) => {
      const n = counts[i] || 0;
      const pct = total ? Math.round((n / total) * 100) : 0;
      const k = key && key + ":" + i;
      const prev = k && barMemory.has(k) ? barMemory.get(k) : 0;
      const fill = h("div", { class: "bar-fill", style: { width: prev + "%" } });
      if (k) barMemory.set(k, pct);
      if (prev !== pct) requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = pct + "%")));
      return h("div", { class: "bar" + (i === highlight ? " mine" : "") },
        h("div", { class: "bar-top" }, h("span", {}, o), h("b", {}, n + " · " + pct + "%")),
        h("div", { class: "bar-track" }, fill));
    }));
}

// Конфетти в оранжевой гамме
export function confetti(x, y) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const colors = ["#ff8a3d", "#ffb84d", "#f76707", "#ffd9a0", "#d9480f", "#ff9b6b"];
  const box = h("div", { class: "confetti", style: { left: (x ?? innerWidth / 2) + "px", top: (y ?? innerHeight * 0.6) + "px" } });
  for (let i = 0; i < 42; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 70 + Math.random() * 190;
    box.append(h("i", { style: {
      background: colors[i % colors.length],
      "--dx": Math.cos(a) * d + "px", "--dy": Math.sin(a) * d - 60 + Math.random() * 120 + "px",
      "--rot": Math.random() * 720 - 360 + "deg", animationDelay: Math.random() * 0.12 + "s",
    } }));
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 1700);
}