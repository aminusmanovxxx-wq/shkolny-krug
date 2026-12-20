import { h, run, toast, fmtDate, liveList, confirmBox, copyText, fileSafe, download } from "../util.js";
import { normalizeDeck, SCHEMA_EXAMPLE } from "../deck.js";
import { downloadDeck } from "./library.js";

const ROLE = { teacher: "Учитель", student: "Ученик" };
const STATUS = { pending: "Ждёт", approved: "Одобрен", rejected: "Отклонён" };

function usersTab(ctx) {
  const { db } = ctx;
  const box = h("div", { class: "stack" });
  const paint = liveList(box, (users) => {
    const all = [...(users || [])].sort((a, b) => b.createdAt - a.createdAt);
    const pend = all.filter((u) => u.status === "pending");
    const rest = all.filter((u) => u.status !== "pending");
    const row = (u) =>
      h("article", { class: "card row between wrap person" },
        h("div", {},
          h("b", {}, u.name), h("p", { class: "muted small" }, `${ROLE[u.role] || u.role}${u.cls ? " · " + u.cls : ""} · ${u.email} · ${fmtDate(u.createdAt)}`)),
        h("div", { class: "row wrap" },
          h("span", { class: "badge " + u.status }, STATUS[u.status] || u.status),
          u.status !== "approved" && h("button", { class: "btn", onclick: (e) => run(e.currentTarget, () => db.merge("users/" + u.id, { status: "approved" })) }, "Одобрить"),
          u.status !== "rejected" && h("button", { class: "btn ghost", onclick: (e) => run(e.currentTarget, () => db.merge("users/" + u.id, { status: "rejected" })) }, u.status === "approved" ? "Заблокировать" : "Отклонить"),
          h("button", { class: "btn link", onclick: (e) => run(e.currentTarget, async () => { if (await confirmBox("Удалить заявку " + u.name + "?")) await db.del("users/" + u.id); }) }, "Удалить")));
    return [
      h("h3", {}, `Ждут решения: ${pend.length}`),
      pend.length ? pend.map(row) : h("p", { class: "muted" }, "Новых заявок нет."),
      h("h3", {}, `Все остальные: ${rest.length}`),
      rest.length ? rest.map(row) : h("p", { class: "muted" }, "Пока никого."),
    ];
  });
  ctx.sub(db.watchCol("users", (l, err) => (err ? box.replaceChildren(h("p", { class: "muted" }, "Нет доступа.")) : paint(l))));
  return box;
}

const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function makeCode() {
  const b = new Uint32Array(8);
  crypto.getRandomValues(b);
  const c = [...b].map((x) => ALPHA[x % ALPHA.length]).join("");
  return `KR-${c.slice(0, 4)}-${c.slice(4)}`;
}

function codesTab(ctx) {
  const { db, me } = ctx;
  const sel = h("select", { name: "n", style: { width: "6rem" } }, [1, 3, 5, 10, 20].map((n) => h("option", { value: n }, n)));
  sel.value = "3";
  const list = h("div", { class: "stack" });
  let names = {};
  let codes = [];
  const paint = liveList(list, () => {
    const all = [...codes].sort((a, b) => (a.used ? 1 : 0) - (b.used ? 1 : 0) || b.createdAt - a.createdAt);
    const free = all.filter((c) => !c.used);
    if (!all.length) return h("div", { class: "empty" }, h("b", {}, "Кодов пока нет"), h("p", { class: "muted" }, "Создайте код и передайте учителю."));
    return [
      free.length > 1 && h("button", { class: "btn ghost", onclick: async () => { await copyText(free.map((c) => c.id).join("\n")); toast("Свободные коды скопированы", "ok"); } }, `Скопировать все свободные (${free.length})`),
      all.map((c) =>
        h("article", { class: "card row between wrap" },
          h("div", {}, h("span", { class: "code-chip" + (c.used ? " used" : "") }, c.id),
            c.used && h("p", { class: "muted small" }, "Использовал: " + (names[c.usedBy] || c.usedBy))),
          h("div", { class: "row wrap" },
            h("span", { class: "badge " + (c.used ? "done" : "live") }, c.used ? "Использован" : "Свободен"),
            !c.used && h("button", { class: "btn ghost sm", onclick: async () => { await copyText(c.id); toast("Код скопирован", "ok"); } }, "Копировать"),
            h("button", { class: "btn link", onclick: (e) => run(e.currentTarget, () => db.del("teacherCodes/" + c.id)) }, "Удалить")))),
    ];
  });
  ctx.sub(db.watchCol("teacherCodes", (l, err) => { if (err) return list.replaceChildren(h("p", { class: "muted" }, "Нет доступа.")); codes = l || []; paint(codes); }));
  ctx.sub(db.watchCol("users", (l) => { names = Object.fromEntries((l || []).map((u) => [u.id, u.name])); paint(codes); }));
  const form = h("form", { class: "card row wrap" },
    h("div", { class: "grow" }, h("b", {}, "Коды активации учителей"),),
    sel, h("button", { class: "btn", type: "submit" }, "Создать"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button"), async () => {
      const n = Number(sel.value);
      const ops = Array.from({ length: n }, () => ({ type: "set", path: "teacherCodes/" + makeCode(), data: { used: false, createdAt: Date.now(), createdBy: me.uid } }));
      await db.batch(ops);
      toast(`Создано кодов: ${n}`, "ok");
    });
  });
  return h("div", { class: "stack" }, form, list);
}

function promptFor(o) {
  return `Составь школьную презентацию.
Школа: Верхнеуслонская СОШ. Предмет: ${o.subject}. Класс: ${o.cls}. Тема: ${o.topic}.
Пожелания: ${o.wish || "нет"}.
Верни ТОЛЬКО JSON такого формата (слайдов 6–10, хотя бы один опрос type=poll, на слайдах короткие тезисы, в note — подсказка учителю):
${SCHEMA_EXAMPLE}`;
}

function ordersTab(ctx) {
  const { db } = ctx;
  const box = h("div", { class: "stack" });
  const paint = liveList(box, (orders) => {
    const all = [...(orders || [])].sort((a, b) => (a.status === "new" ? 0 : 1) - (b.status === "new" ? 0 : 1) || b.createdAt - a.createdAt);
    if (!all.length) return h("div", { class: "empty" }, h("b", {}, "Заказов нет"));
    return all.map((o) => {
      const ta = h("textarea", { rows: 5, value: o.result ? JSON.stringify(o.result, null, 2) : "" });
      const note = h("input", { value: o.note || "" });
      return h("article", { class: "card stack order" },
        h("div", { class: "row between wrap" }, h("b", {}, o.topic), h("span", { class: "badge " + o.status }, o.status === "new" ? "В очереди" : "Готово")),
        h("p", { class: "muted small" }, `${o.teacher} · ${o.subject} · ${o.cls} · ${fmtDate(o.createdAt)}`),
        o.wish && h("p", {}, o.wish),
        h("button", { class: "btn link", onclick: async () => { await copyText(promptFor(o)); toast("Запрос скопирован — вставьте его Claude", "ok"); } }, "Скопировать запрос для Claude"),
        ta, note,
        h("div", { class: "row wrap" },
          h("button", {
            class: "btn", onclick: (e) => run(e.currentTarget, async () => {
              const patch = { status: "done", note: note.value.trim() };
              if (ta.value.trim()) {
                let raw;
                try { raw = JSON.parse(ta.value); } catch { throw new Error("JSON не читается — проверьте скобки и кавычки"); }
                patch.result = normalizeDeck(raw);
              }
              await db.merge("orders/" + o.id, patch);
              toast("Заказ выполнен", "ok");
            }),
          }, o.status === "done" ? "Сохранить" : "Выполнено"),
          o.result && h("button", { class: "btn ghost", onclick: (e) => run(e.currentTarget, () => downloadDeck(o.result)) }, "Проверить .pptx"),
          h("button", { class: "btn link", onclick: (e) => run(e.currentTarget, async () => { if (await confirmBox("Удалить заказ?")) await db.del("orders/" + o.id); }) }, "Удалить")));
    });
  });
  ctx.sub(db.watchCol("orders", (l, err) => (err ? box.replaceChildren(h("p", { class: "muted" }, "Нет доступа.")) : paint(l))));
  return box;
}

function prettySize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  return bytes < 1024 * 1024 ? Math.round(bytes / 1024) + " КБ" : (bytes / (1024 * 1024)).toFixed(1) + " МБ";
}

function pptxTab(ctx) {
  const { db } = ctx;
  const title = h("input", { maxLength: 120, placeholder: "Например, История России — реформы Петра I" });
  const subject = h("input", { maxLength: 60, placeholder: "Предмет (необязательно)" });
  const grades = h("input", { maxLength: 20, placeholder: "Класс, например 7А или 7–8" });
  const file = h("input", { type: "file", accept: ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation", required: true });
  const list = h("div", { class: "stack" }, h("p", { class: "muted" }, "Загрузка списка…"));

  const paint = liveList(list, (items) => {
    const all = [...(items || [])].sort((a, b) => (b.uploadedAt || 0) - (a.uploadedAt || 0));
    if (!all.length) return h("div", { class: "empty" }, h("b", {}, "Презентаций пока нет"), h("p", { class: "muted" }, "Загруженные PPTX будут появляться здесь."));
    return all.map((item) => h("article", { class: "card row between wrap" },
      h("div", { class: "grow" },
        h("b", {}, item.title || item.fileName),
        h("p", { class: "muted small" }, [item.subject, item.grades, prettySize(item.size), fmtDate(item.uploadedAt)].filter(Boolean).join(" · ")),
        h("p", { class: "muted small" }, item.fileName || "")),
      h("div", { class: "row wrap" },
        h("button", { class: "btn ghost", onclick: (e) => run(e.currentTarget, async () => {
          const blob = await db.getLibraryFileBlob(item.id);
          await download(blob, fileSafe(item.fileName || item.title));
        }) }, "Скачать"),
        h("button", { class: "btn link", onclick: (e) => run(e.currentTarget, async () => {
          if (await confirmBox("Удалить презентацию «" + (item.title || item.fileName) + "»?")) {
            await db.deleteLibraryFile(item.id);
            toast("Презентация удалена", "ok");
          }
        }) }, "Удалить"))));
  });
  ctx.sub(db.watchCol("libraryFiles", (items, err) => {
    if (err) return list.replaceChildren(h("p", { class: "muted" }, "Не удалось загрузить список файлов."));
    paint(items);
  }));

  const form = h("form", { class: "card stack" },
    h("h3", {}, "Добавить презентацию PowerPoint"),
    h("p", { class: "muted small" }, "Загрузите настоящий файл .pptx. Он появится в библиотеке учителей и будет доступен для скачивания. Максимальный размер — 15 МБ."),
    h("label", { class: "field" }, h("span", {}, "Название в библиотеке"), title),
    h("label", { class: "field" }, h("span", {}, "Предмет"), subject),
    h("label", { class: "field" }, h("span", {}, "Класс"), grades),
    h("label", { class: "field" }, h("span", {}, "Файл .pptx"), file),
    h("button", { class: "btn", type: "submit" }, "Загрузить в библиотеку"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button[type=submit]"), async () => {
      const selected = file.files && file.files[0];
      if (!selected) throw new Error("Выберите файл .pptx");
      await db.uploadLibraryFile(selected, { title: title.value, subject: subject.value, grades: grades.value });
      form.reset();
      toast("Презентация добавлена в библиотеку", "ok");
    });
  });
  return h("div", { class: "stack" }, form, list);
}

function weekTab(ctx) {
  const { db } = ctx;
  const title = h("input", { maxLength: 100 });
  const ta = h("textarea", { rows: 12,  });
  const file = h("input", { type: "file", accept: "application/json,.json" });
  file.addEventListener("change", async () => {
    const f = file.files[0];
    if (f) { ta.value = await f.text(); try { const j = JSON.parse(ta.value); if (j.title && !title.value) title.value = j.title; } catch {} }
  });
  const history = h("div", { class: "stack" });
  ctx.sub(db.watchCol("weeks", (l) => {
    const all = [...(l || [])].sort((a, b) => b.publishedAt - a.publishedAt);
    history.replaceChildren(h("h3", {}, "Опубликованные недели"),
      ...(all.length ? all.map((w, i) => h("div", { class: "card row between wrap" },
        h("div", {}, h("b", {}, w.title), h("p", { class: "muted small" }, `${(w.items || []).length} презентаций · ${fmtDate(w.publishedAt)}${i === 0 ? " · сейчас на витрине" : ""}`)),
        h("button", { class: "btn link", onclick: (e) => run(e.currentTarget, async () => { if (await confirmBox("Удалить «" + w.title + "»?")) await db.del("weeks/" + w.id); }) }, "Удалить")))
        : [h("p", { class: "muted" }, "Пока ничего.")]));
  }));

  const form = h("form", { class: "card stack" },
    h("h3", {}, "Опубликовать материалы недели"),
        h("pre", { class: "code" }, SCHEMA_EXAMPLE),
    h("label", { class: "field" }, h("span", {}, "Название недели"), title),
    h("label", { class: "field" }, h("span", {}, "Файл .json"), file),
    h("label", { class: "field" }, h("span", {}, "Или вставьте JSON"), ta),
    h("div", { class: "row wrap" },
      h("button", {
        type: "button", class: "btn ghost", onclick: (e) => run(e.currentTarget, async () => {
          const r = await fetch("materials/week.sample.json");
          if (!r.ok) throw new Error("Пример недоступен");
          const j = await r.json();
          ta.value = JSON.stringify(j, null, 2);
          if (!title.value) title.value = j.title || "Материалы недели";
        }),
      }, "Подставить пример"),
      h("button", { class: "btn", type: "submit" }, "Опубликовать")));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button[type=submit]"), async () => {
      let raw;
      try { raw = JSON.parse(ta.value); } catch { throw new Error("JSON не читается — проверьте скобки и кавычки"); }
      const arr = Array.isArray(raw) ? raw : raw.items;
      if (!Array.isArray(arr) || !arr.length) throw new Error('Нужен массив "items" с презентациями');
      if (arr.length > 14) throw new Error("Слишком много презентаций за раз (максимум 14)");
      const items = arr.map((d, i) => { try { return normalizeDeck(d); } catch (e) { throw new Error(`Презентация ${i + 1}: ${e.message}`); } });
      const name = title.value.trim() || raw.title;
      if (!name) throw new Error("Введите название недели");
      await db.add("weeks", { title: name, items, publishedAt: Date.now() });
      ta.value = ""; title.value = ""; file.value = "";
      toast(`Опубликовано презентаций: ${items.length}`, "ok");
    });
  });
  return h("div", { class: "stack" }, form, history);
}

export function adminView(ctx) {
  const tabs = { users: ["Ученики", usersTab], codes: ["Коды учителей", codesTab], orders: ["Заказы", ordersTab], pptx: ["Файлы PPTX", pptxTab], week: ["Неделя", weekTab] };
  const body = h("div", {});
  const nav = h("div", { class: "tabs" });
  let cur = sessionStorage.getItem("sk_admin_tab") || "users";
  const subs = [];
  const open = (k) => {
    cur = k;
    sessionStorage.setItem("sk_admin_tab", k);
    // подписки вкладки живут в ctx.sub вьюхи — вкладка собирает свои через временный ctx
    subs.splice(0).forEach((u) => { try { u(); } catch {} });
    const tctx = { ...ctx, sub: (u) => { subs.push(u); return u; } };
    body.replaceChildren(tabs[k][1](tctx));
    nav.replaceChildren(...Object.entries(tabs).map(([key, [label]]) => h("button", { class: "tab" + (key === k ? " on" : ""), onclick: () => open(key) }, label)));
  };
  ctx.sub(() => subs.splice(0).forEach((u) => { try { u(); } catch {} }));
  open(tabs[cur] ? cur : "users");
  const state = ctx.sys.emergency ? h("div", { class: "card notice" }, h("b", {}, "Аварийный режим включён"), ctx.sys.message && h("p", { class: "muted small" }, "Причина: " + ctx.sys.message)) : null;
  return h("div", { class: "page" }, state, nav, body);
}