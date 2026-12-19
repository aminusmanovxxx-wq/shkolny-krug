import { h, run, toast, confetti, fmtDate, liveList, bars, confirmBox, normCls, matchesClass, targetLabel } from "../util.js";

// ---------- общее ----------
function slideNode(sl, idx, total) {
  const prog = h("div", { class: "prog" }, h("i", { style: { width: ((idx + 1) / total) * 100 + "%" } }));
  if (sl.type === "poll") {
    return h("div", { class: "stage-slide poll", key: idx }, prog,
      h("p", { class: "eyebrow" }, "Вопрос классу"), h("h2", {}, sl.question));
  }
  return h("div", { class: "stage-slide", key: idx }, prog,
    h("p", { class: "eyebrow" }, `Слайд ${idx + 1} из ${total}`),
    h("h2", {}, sl.title),
    sl.bullets && sl.bullets.length ? h("ul", {}, sl.bullets.map((b) => h("li", {}, b))) : null);
}

function countsFor(answers, slideIdx, n) {
  const c = Array(n).fill(0);
  let total = 0;
  for (const a of answers) if (a.slide === slideIdx && c[a.choice] !== undefined) { c[a.choice]++; total++; }
  return { c, total };
}

// ---------- конструктор ----------
function builder(ctx) {
  const { db, me } = ctx;
  const rows = h("div", { class: "stack" });
  const addRow = (kind = "slide") => {
    const sel = h("select", { name: "kind" }, h("option", { value: "slide" }, "Слайд"), h("option", { value: "poll" }, "Опрос"));
    sel.value = kind;
    const ta = h("textarea", { name: "body", rows: 3 });
    const ttl = h("input", { name: "title", maxLength: 140 });
    const sync = () => {
      const poll = sel.value === "poll";
      ttl.placeholder = "";
      ta.placeholder = "";
    };
    sel.addEventListener("change", sync);
    sync();
    const row = h("div", { class: "qblock" },
      h("div", { class: "row" }, sel, h("button", { type: "button", class: "btn link", onclick: () => { if (rows.children.length > 1) row.remove(); } }, "Убрать")),
      ttl, ta);
    rows.append(row);
  };
  addRow();
  addRow("poll");

  const form = h("form", { class: "card stack" },
    h("h3", {}, "Новая интерактивная презентация"),
    h("div", { class: "row wrap" },
      h("label", { class: "field grow" }, h("span", {}, "Название"), h("input", { name: "name", required: true, maxLength: 120 })),
      h("label", { class: "field", style: { width: "9rem" } }, h("span", {}, "Для кого"), h("input", { name: "cls", value: "all" }))),
    rows,
    h("div", { class: "row wrap" },
      h("button", { type: "button", class: "btn ghost", onclick: () => rows.children.length < 30 && addRow() }, "+ слайд"),
      h("button", { type: "submit", class: "btn" }, "Начать показ")));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button[type=submit]"), async () => {
      const slides = [...rows.children].map((r, i) => {
        const kind = r.querySelector("[name=kind]").value;
        const title = r.querySelector("[name=title]").value.trim();
        const lines = r.querySelector("[name=body]").value.split("\n").map((x) => x.trim()).filter(Boolean);
        if (!title) throw new Error(`Слайд ${i + 1}: заполните заголовок`);
        if (kind === "poll") {
          const options = [...new Set(lines)].slice(0, 6);
          if (options.length < 2) throw new Error(`Слайд ${i + 1}: у опроса нужно минимум 2 варианта`);
          return { type: "poll", question: title, options };
        }
        return { type: "slide", title, bullets: lines.slice(0, 10) };
      });
      const id = await db.add("sessions", {
        title: form.elements.name.value.trim(), owner: me.uid, ownerName: me.name,
        cls: normCls(form.elements.cls.value) || "ALL", slides, current: 0, status: "live", createdAt: Date.now(),
      });
      ctx.go("/live/" + id + "/host");
    });
  });
  return form;
}

// ---------- список ----------
export function liveListView(ctx) {
  const { db, me } = ctx;
  const isStaff = me.canTeach;
  const list = h("div", { class: "stack" });
  const paint = liveList(list, (all) => {
    let items = [...(all || [])];
    if (isStaff) items = me.admin ? items : items.filter((s) => s.owner === me.uid);
    else items = items.filter((s) => s.status === "live" && matchesClass(s.cls, me.profile && me.profile.cls));
    items.sort((a, b) => (b.status === "live") - (a.status === "live") || b.createdAt - a.createdAt);
    if (!items.length) {
      return h("div", { class: "empty" }, h("b", {}, isStaff ? "Пока нет презентаций" : "Сейчас нет идущих презентаций"),
        h("p", { class: "muted" }, isStaff ? "Создайте новую или запустите из библиотеки." : "Когда учитель начнёт показ, он появится здесь."));
    }
    return items.map((s) =>
      h("article", { class: "card session" },
        h("div", { class: "row between" }, h("h3", {}, s.title), h("span", { class: "badge " + (s.status === "live" ? "live" : "done") }, s.status === "live" ? "Идёт" : "Завершена")),
        h("p", { class: "muted small" }, `${targetLabel(s.cls)} · ${s.ownerName} · ${fmtDate(s.createdAt)}`),
        h("div", { class: "row wrap" },
          s.status === "live" && h("button", { class: "btn", onclick: () => ctx.go("/live/" + s.id + (isStaff && (me.admin || s.owner === me.uid) ? "/host" : "")) }, isStaff ? "Открыть пульт" : "Войти"),
          isStaff && (me.admin || s.owner === me.uid) && h("button", {
            class: "btn danger", onclick: (e) => run(e.currentTarget, async () => {
              if (await confirmBox("Удалить презентацию «" + s.title + "»?")) await db.del("sessions/" + s.id);
            }),
          }, "Удалить"))));
  });
  const sessionQuery = me.admin
    ? {}
    : isStaff
      ? { where: ["owner", "==", me.uid] }
      : { where: ["cls", "in", [normCls(me.profile.cls), "ALL"]] };
  ctx.sub(db.watchCol("sessions", (l, err) => (err ? list.replaceChildren(h("p", { class: "muted" }, "Нет доступа.")) : paint(l)), sessionQuery));
  return h("div", { class: isStaff ? "page two" : "page" }, isStaff && builder(ctx), h("div", { class: "stack" }, h("h3", {}, isStaff ? "Мои презентации" : "Идут сейчас"), list));
}

// ---------- пульт ведущего ----------
export function hostView(ctx, id) {
  const { db, me } = ctx;
  let s = null;
  let answers = [];
  const stage = h("div", { class: "stage" });
  const side = h("div", { class: "stack" });
  const bar = h("div", { class: "row between wrap" });
  const results = h("div", { class: "stack" });

  const go = (n) => {
    if (!s || s.status !== "live") return;
    const cur = Math.max(0, Math.min(s.slides.length - 1, n));
    if (cur !== s.current) db.merge("sessions/" + id, { current: cur }).catch(() => toast("Не удалось переключить слайд", "error"));
  };

  const paintResults = () => {
    if (!s) return;
    const sl = s.slides[s.current];
    if (sl.type !== "poll") return results.replaceChildren();
    const { c, total } = countsFor(answers, s.current, sl.options.length);
    results.replaceChildren(h("p", { class: "muted small" }, `Ответили: ${total}`), bars(sl.options, c, total, -1, `live:${id}:${s.current}`));
  };

  let shown = -1;
  const paintAll = () => {
    if (!s) return;
    const sl = s.slides[s.current];
    const ended = s.status !== "live";
    if (shown !== s.current) { stage.replaceChildren(slideNode(sl, s.current, s.slides.length)); shown = s.current; }
    bar.replaceChildren(
      h("div", {}, h("h3", {}, s.title), h("p", { class: "muted small" }, `${targetLabel(s.cls)} · слайд ${s.current + 1} из ${s.slides.length}${ended ? " · завершена" : ""}`)),
      h("div", { class: "row" },
        h("button", { class: "btn ghost", disabled: ended || s.current === 0, onclick: () => go(s.current - 1) }, "← Назад"),
        h("button", { class: "btn", disabled: ended || s.current === s.slides.length - 1, onclick: () => go(s.current + 1) }, "Далее →"),
        ended
          ? h("button", { class: "btn ghost", onclick: () => ctx.go("/live") }, "К списку")
          : h("button", { class: "btn danger", onclick: (e) => run(e.currentTarget, async () => { if (await confirmBox("Завершить показ для всех?")) await db.merge("sessions/" + id, { status: "ended" }); }) }, "Завершить")));
    side.replaceChildren(h("p", { class: "eyebrow" }, "Слайды"),
      ...s.slides.map((x, i) => h("button", { class: "thumb" + (i === s.current ? " on" : ""), onclick: () => go(i) },
        h("b", {}, i + 1), h("span", {}, x.type === "poll" ? "❓ " + x.question : x.title))));
    paintResults();
  };

  ctx.sub(db.watchDoc("sessions/" + id, (d, err) => {
    if (err || !d) return stage.replaceChildren(h("div", { class: "empty" }, h("b", {}, "Презентация не найдена")));
    if (!me.admin && d.owner !== me.uid) return ctx.go("/live/" + id);
    s = d;
    paintAll();
  }));
  ctx.sub(db.watchCol(`sessions/${id}/answers`, (l) => { answers = l || []; paintResults(); }));

  const onKey = (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); go(s.current + 1); }
    if (e.key === "ArrowLeft") go(s.current - 1);
  };
  document.addEventListener("keydown", onKey);
  ctx.sub(() => document.removeEventListener("keydown", onKey));

  return h("div", { class: "page host" }, bar, h("div", { class: "host-grid" }, h("div", { class: "stack" }, stage, results), side));
}

// ---------- экран ученика ----------
export function watchView(ctx, id) {
  const { db, me } = ctx;
  let s = null;
  let answers = [];
  const stage = h("div", { class: "stage" });
  const interact = h("div", { class: "stack" });
  const head = h("div", { class: "row between wrap" });
  let shown = -1;

  const paintInteract = () => {
    if (!s) return;
    const sl = s.slides[s.current];
    if (s.status !== "live" || sl.type !== "poll") return interact.replaceChildren();
    const mine = answers.find((a) => a.id === `${s.current}_${me.uid}`);
    if (mine) {
      const { c, total } = countsFor(answers, s.current, sl.options.length);
      return interact.replaceChildren(h("p", { class: "muted small" }, "Ответ принят. Так отвечает класс (" + total + "):"), bars(sl.options, c, total, mine.choice, `live:${id}:${s.current}`));
    }
    interact.replaceChildren(h("div", { class: "opts big" }, sl.options.map((o, i) =>
      h("button", {
        class: "opt-btn", onclick: (e) => run(e.currentTarget, async () => {
          const r = e.currentTarget.getBoundingClientRect();
          await db.set(`sessions/${id}/answers/${s.current}_${me.uid}`, { slide: s.current, uid: me.uid, choice: i, at: Date.now() });
          confetti(r.left + r.width / 2, r.top + r.height / 2);
        }),
      }, h("b", {}, String.fromCharCode(65 + i)), h("span", {}, o)))));
  };

  const paintAll = () => {
    if (!s) return;
    head.replaceChildren(h("div", {}, h("h3", {}, s.title), h("p", { class: "muted small" }, s.ownerName)),
      h("span", { class: "badge " + (s.status === "live" ? "live" : "done") }, s.status === "live" ? "Идёт" : "Завершена"));
    if (s.status !== "live") {
      stage.replaceChildren(h("div", { class: "stage-slide" }, h("p", { class: "eyebrow" }, "Конец"), h("h2", {}, "Презентация завершена"),
        h("button", { class: "btn", onclick: () => ctx.go("/live") }, "К списку")));
      shown = -2;
    } else if (shown !== s.current) {
      stage.replaceChildren(slideNode(s.slides[s.current], s.current, s.slides.length));
      shown = s.current;
    }
    paintInteract();
  };

  ctx.sub(db.watchDoc("sessions/" + id, (d, err) => {
    if (err || !d) return stage.replaceChildren(h("div", { class: "empty" }, h("b", {}, "Презентация не найдена")));
    s = d;
    paintAll();
  }));
  ctx.sub(db.watchCol(`sessions/${id}/answers`, (l) => { answers = l || []; paintInteract(); }));

  return h("div", { class: "page host" }, head, stage, interact,
    h("button", { class: "btn link", onclick: () => ctx.go("/live") }, "← К списку"));
}