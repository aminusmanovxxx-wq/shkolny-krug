import { h, run, toast, confetti, fmtDate, liveList, subGroup, bars, confirmBox, normCls, matchesClass, targetLabel } from "../util.js";

const drafts = new Map(); // pollId -> выбранные варианты ученика (до отправки)

function tally(poll, votes) {
  const counts = poll.questions.map((q) => q.options.map(() => 0));
  for (const v of votes) (v.a || []).forEach((ix, qi) => {
    if (counts[qi] && counts[qi][ix] !== undefined) counts[qi][ix]++;
  });
  return counts;
}

function pollCard(ctx, poll, group, isStaff) {
  const { db, me } = ctx;
  const body = h("div", { class: "stack" });
  const canManage = isStaff && (me.admin || poll.owner === me.uid);
  const open = poll.status === "open";
  let votes = [];
  let loaded = false;

  const paint = () => {
    if (!loaded) return body.replaceChildren(h("p", { class: "muted small" }, "Загрузка…"));
    const mine = votes.find((v) => v.id === me.uid);
    const counts = tally(poll, votes);
    const showResults = isStaff || !!mine || !open;
    const qs = poll.questions.map((q, qi) => {
      const total = votes.length;
      return h("div", { class: "q" },
        h("p", { class: "qtitle" }, `${qi + 1}. ${q.q}`),
        showResults
          ? bars(q.options, counts[qi], total, mine ? (mine.a || [])[qi] : -1, `poll:${poll.id}:${qi}`)
          : h("div", { class: "opts" }, q.options.map((o, oi) =>
              h("label", { class: "opt" },
                h("input", {
                  type: "radio", name: `q${qi}`, checked: (drafts.get(poll.id) || [])[qi] === oi,
                  onchange: () => { const d = drafts.get(poll.id) || []; d[qi] = oi; drafts.set(poll.id, d); },
                }),
                h("span", {}, o)))));
    });
    const foot = [];
    if (!isStaff && open && !mine) {
      foot.push(h("button", {
        class: "btn", onclick: (e) => run(e.currentTarget, async () => {
          const box = e.currentTarget.getBoundingClientRect();
          const d = drafts.get(poll.id) || [];
          if (poll.questions.some((_, i) => d[i] === undefined)) throw new Error("Ответьте на все вопросы");
          await db.set(`polls/${poll.id}/votes/${me.uid}`, {
            a: poll.questions.map((_, i) => d[i]),
            who: poll.anonymous ? null : me.name,
            cls: me.profile ? me.profile.cls : "",
            at: Date.now(),
          });
          drafts.delete(poll.id);
          toast("Ответ принят. Спасибо!", "ok");
          confetti(box.left + box.width / 2, box.top);
        }),
      }, "Отправить"));
    }
    if (!isStaff && mine) foot.push(h("p", { class: "muted small" }, "Ваш ответ принят — вот как отвечает класс."));
    if (isStaff) foot.push(h("p", { class: "muted small" }, `Ответили: ${votes.length}` + (poll.anonymous ? " · анонимно" : "")));
    body.replaceChildren(...qs, ...foot);
  };

  group.add(db.watchCol(`polls/${poll.id}/votes`, (l) => { votes = l || []; loaded = true; paint(); }));
  paint();

  return h("article", { class: "card poll" },
    h("div", { class: "row between" }, h("h3", {}, poll.title), h("span", { class: "badge " + (open ? "live" : "done") }, open ? "Открыт" : "Закрыт")),
    h("p", { class: "muted small" }, `${targetLabel(poll.cls)} · ${poll.ownerName} · ${fmtDate(poll.createdAt)}`),
    body,
    canManage && h("div", { class: "row wrap" },
      h("button", { class: "btn ghost", onclick: (e) => run(e.currentTarget, () => db.merge("polls/" + poll.id, { status: open ? "closed" : "open" })) }, open ? "Закрыть опрос" : "Открыть снова"),
      h("button", {
        class: "btn danger", onclick: (e) => run(e.currentTarget, async () => {
          if (await confirmBox("Удалить опрос «" + poll.title + "» вместе с ответами?")) await db.del("polls/" + poll.id);
        }),
      }, "Удалить")));
}

function builder(ctx) {
  const { db, me } = ctx;
  const qBox = h("div", { class: "stack" });
  const addQ = () => {
    const blk = h("div", { class: "qblock" },
      h("label", { class: "field" }, h("span", {}, "Вопрос"), h("input", { name: "q", maxLength: 200, required: true })),
      h("label", { class: "field" }, h("span", {}, "Варианты — каждый с новой строки (2–6)"), h("textarea", { name: "opts", rows: 3, required: true })),
      h("button", { type: "button", class: "btn link", onclick: () => { if (qBox.children.length > 1) blk.remove(); } }, "Убрать вопрос"));
    qBox.append(blk);
  };
  addQ();

  const form = h("form", { class: "card stack" },
    h("h3", {}, "Новый опрос"),
    h("label", { class: "field" }, h("span", {}, "Название"), h("input", { name: "title", required: true, maxLength: 120 })),
    h("div", { class: "row wrap" },
      h("label", { class: "field grow" }, h("span", {}, "Для кого"), h("input", { name: "cls", value: "all" })),
      h("label", { class: "check" }, h("input", { type: "checkbox", name: "anon", checked: true }), h("span", {}, "Анонимно (имена не сохраняются)"))),
    qBox,
    h("div", { class: "row wrap" },
      h("button", { type: "button", class: "btn ghost", onclick: () => { if (qBox.children.length < 8) addQ(); } }, "+ вопрос"),
      h("button", { class: "btn", type: "submit" }, "Опубликовать")));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button[type=submit]"), async () => {
      const questions = [...qBox.children].map((b, i) => {
        const q = b.querySelector("[name=q]").value.trim();
        const options = [...new Set(b.querySelector("[name=opts]").value.split("\n").map((x) => x.trim()).filter(Boolean))].slice(0, 6).map((x) => x.slice(0, 100));
        if (!q) throw new Error(`Вопрос ${i + 1}: введите текст`);
        if (options.length < 2) throw new Error(`Вопрос ${i + 1}: нужно минимум 2 разных варианта`);
        return { q, options };
      });
      const cls = normCls(form.elements.cls.value) || "ALL";
      await db.add("polls", {
        title: form.elements.title.value.trim(), cls, anonymous: form.elements.anon.checked,
        questions, status: "open", owner: me.uid, ownerName: me.name, createdAt: Date.now(),
      });
      form.reset();
      form.elements.cls.value = "all";
      form.elements.anon.checked = true;
      qBox.replaceChildren();
      addQ();
      toast("Опрос опубликован", "ok");
      confetti();
    });
  });
  return form;
}

export function pollsView(ctx) {
  const { db, me } = ctx;
  const isStaff = me.canTeach;
  const list = h("div", { class: "stack" });
  const group = subGroup();
  ctx.sub(group.clear);

  const paint = liveList(list, (polls) => {
    group.clear();
    let items = [...(polls || [])];
    if (isStaff) items = me.admin ? items : items.filter((p) => p.owner === me.uid);
    else items = items.filter((p) => matchesClass(p.cls, me.profile && me.profile.cls));
    items.sort((a, b) => (b.status === "open") - (a.status === "open") || b.createdAt - a.createdAt);
    if (!items.length) return h("div", { class: "empty" }, h("b", {}, isStaff ? "Вы ещё не создавали опросов" : "Для вашего класса пока нет опросов"));
    return items.map((p) => pollCard(ctx, p, group, isStaff));
  });
  const pollQuery = me.admin
    ? {}
    : isStaff
      ? { where: ["owner", "==", me.uid] }
      : { where: ["cls", "in", [normCls(me.profile.cls), "ALL"]] };
  ctx.sub(db.watchCol("polls", (l, err) => (err ? list.replaceChildren(h("p", { class: "muted" }, "Нет доступа.")) : paint(l)), pollQuery));

  return h("div", { class: isStaff ? "page two" : "page" },
    isStaff && builder(ctx),
    h("div", { class: "stack" }, h("h3", {}, isStaff ? "Опросы" : "Опросы для вас"), list));
}

[executed on device: DESKTOP-763GRSI (d29967d4-b096-4078-bd20-49ea9654116c)]