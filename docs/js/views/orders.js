import { h, run, toast, confetti, fmtDate, liveList, normCls, CLS_RE } from "../util.js";
import { downloadDeck } from "./library.js";

const STATUS = { new: "В очереди", done: "Готово" };

export function ordersView(ctx) {
  const { db, me } = ctx;
  const form = h("form", { class: "card stack" },
    h("h3", {}, "Заказать материал"),
    h("div", { class: "row wrap" },
      h("label", { class: "field grow" }, h("span", {}, "Предмет"), h("input", { name: "subject", required: true, maxLength: 60 })),
      h("label", { class: "field", style: { width: "7rem" } }, h("span", {}, "Класс"), h("input", { name: "cls", required: true, maxLength: 4 }))),
    h("label", { class: "field" }, h("span", {}, "Тема"), h("input", { name: "topic", required: true, maxLength: 140 })),
    h("label", { class: "field" }, h("span", {}, "Пожелания (необязательно)"), h("textarea", { name: "wish", rows: 3, maxLength: 600 })),
    h("button", { class: "btn", type: "submit" }, "Отправить заказ"));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button"), async () => {
      const cls = normCls(form.elements.cls.value);
      if (!CLS_RE.test(cls)) throw new Error("Укажите класс, например 7А");
      await db.add("orders", {
        uid: me.uid,
        teacher: me.name,
        subject: form.elements.subject.value.trim(),
        cls,
        topic: form.elements.topic.value.trim(),
        wish: form.elements.wish.value.trim(),
        status: "new",
        createdAt: Date.now(),
      });
      form.reset();
      toast("Заказ отправлен", "ok");
      confetti();
    });
  });

  const list = h("div", { class: "stack" });
  const paint = liveList(list, (orders) => {
    const mine = [...(orders || [])].sort((a, b) => b.createdAt - a.createdAt);
    if (!mine.length) return h("p", { class: "muted" }, "Заказов пока нет.");
    return mine.map((o) =>
      h("article", { class: "card order" },
        h("div", { class: "row between" }, h("b", {}, o.topic), h("span", { class: "badge " + o.status }, STATUS[o.status] || o.status)),
        h("p", { class: "muted small" }, `${o.subject} · ${o.cls} · ${fmtDate(o.createdAt)}`),
        o.note && h("p", {}, "Комментарий: " + o.note),
        o.result && h("button", { class: "btn", onclick: (e) => run(e.currentTarget, () => downloadDeck(o.result)) }, "Скачать .pptx")));
  });
  ctx.sub(db.watchCol("orders", (l, err) => (err ? list.replaceChildren(h("p", { class: "muted" }, "Нет доступа.")) : paint(l)), { where: ["uid", "==", me.uid] }));

  return h("div", { class: "page two" }, form, h("div", { class: "stack" }, h("h3", {}, "Мои заказы"), list));
}