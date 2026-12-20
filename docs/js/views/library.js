import { h, run, toast, download, fileSafe, modal, normCls, matchesClass, CLS_RE, fmtDate } from "../util.js";
import { buildPptx } from "../pptx.js";
import { TEMPLATES, toLiveSlides } from "../deck.js";

export async function downloadDeck(deck) {
  const blob = await buildPptx(deck);
  download(blob, fileSafe(deck.title) + ".pptx");
}

// Создать live-сессию из презентации и открыть пульт ведущего
export async function startLive(ctx, deck) {
  const input = h("input", { class: "inp", value: "all" });
  const ok = await modal(
    "Для какого класса?",
    h("div", { class: "stack" }, input),
    "Начать"
  );
  if (!ok) return;
  const target = normCls(input.value) || "ALL";
  if (target !== "ALL" && target !== "ВСЕ" && !(CLS_RE.test(target) || /^\d{1,2}$/.test(target))) {
    toast("Не понял класс. Пример: 7А", "error");
    return;
  }
  const id = await ctx.db.add("sessions", {
    title: deck.title,
    owner: ctx.me.uid,
    ownerName: ctx.me.name,
    cls: target,
    slides: toLiveSlides(deck),
    current: 0,
    status: "live",
    createdAt: Date.now(),
  });
  ctx.go("/live/" + id + "/host");
}

export function deckCard(ctx, deck, { showLive = true } = {}) {
  const preview = h("ol", { class: "preview", hidden: true },
    deck.slides.map((s) => h("li", {}, s.type === "poll" ? "❓ " + s.question : s.title)));
  const meta = [deck.subject, deck.grades && deck.grades + " кл.", deck.slides.length + " слайдов"].filter(Boolean).join(" · ");
  const toggle = h("button", { class: "btn link", onclick: () => { preview.hidden = !preview.hidden; toggle.textContent = preview.hidden ? "Содержание ▾" : "Скрыть ▴"; } }, "Содержание ▾");
  return h("article", { class: "card deck" },
    h("h3", {}, deck.title),
    h("div", { class: "deck-meta" }, h("p", { class: "muted small" }, meta), toggle),
    preview,
    h("div", { class: "deck-actions" },
      h("button", { class: "btn", onclick: (e) => run(e.currentTarget, () => downloadDeck(deck)) }, "Скачать .pptx"),
      showLive && h("button", { class: "btn ghost", onclick: (e) => run(e.currentTarget, () => startLive(ctx, deck)) }, "Провести live")));
}

export function libraryView(ctx) {
  const { me } = ctx;
  const emergency = ctx.sys.emergency && !me.admin;
  const readonly = emergency || !me.canTeach; // без live и шаблонов
  const weekBox = h("div", { class: "stack" }, h("p", { class: "muted" }, "Загрузка…"));
  const fileBox = h("div", { class: "stack" }, h("p", { class: "muted" }, "Загрузка файлов…"));
  ctx.sub(ctx.db.watchCol("libraryFiles", (files, err) => {
    if (err) return fileBox.replaceChildren(h("p", { class: "muted" }, "Файлы библиотеки пока недоступны."));
    const all = [...(files || [])].sort((a, b) => (b.uploadedAt || 0) - (a.uploadedAt || 0));
    fileBox.replaceChildren(
      h("h2", {}, "Презентации PowerPoint"),
      all.length ? h("div", { class: "grid" }, all.map((f) =>
        h("article", { class: "card deck" },
          h("h3", {}, f.title || f.fileName),
          h("p", { class: "muted small" }, [f.subject, f.grades, f.size ? (f.size < 1048576 ? Math.round(f.size / 1024) + " КБ" : (f.size / 1048576).toFixed(1) + " МБ") : "", fmtDate(f.uploadedAt)].filter(Boolean).join(" · ")),
          h("p", { class: "muted small" }, f.fileName || ""),
          h("div", { class: "deck-actions" },
            h("button", { class: "btn", onclick: (e) => run(e.currentTarget, async () => {
              const blob = await ctx.db.getLibraryFileBlob(f.id);
              await download(blob, fileSafe(f.fileName || f.title));
            }) }, "Скачать .pptx"))))) :
        h("div", { class: "empty" }, h("p", { class: "muted" }, "Файлы PowerPoint пока не добавлены.")));
  }));
  ctx.sub(
    ctx.db.watchCol("weeks", (list, err) => {
      if (err) return weekBox.replaceChildren(h("p", { class: "muted" }, "Нет доступа к материалам."));
      const w = [...list].sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0))[0];
      if (!w) {
        return weekBox.replaceChildren(
          h("div", { class: "empty" }, h("b", {}, "Материалы недели пока не опубликованы"),
            h("p", { class: "muted" }, "Администратор загрузит их в ближайшее время.")));
      }
      weekBox.replaceChildren(
        h("p", { class: "eyebrow" }, me.canTeach ? "Библиотека недели" : "Презентации недели"),
        h("h2", {}, w.title),
        h("div", { class: "grid" }, (w.items || []).map((d) => deckCard(ctx, d, { showLive: !readonly }))));
    })
  );

  return h("div", { class: "page" },
    emergency && h("div", { class: "card notice" }, h("b", {}, "Аварийный режим"), h("p", { class: "muted" }, "Опросы, live-презентации и заказы временно закрыты. Загруженные презентации можно смотреть и скачивать.")),
    weekBox,
    fileBox,
    !readonly && h("div", { class: "stack" },
      h("p", { class: "eyebrow" }, "Шаблоны"),
      h("div", { class: "grid" }, TEMPLATES.map((t) =>
        h("article", { class: "card deck tpl" }, h("h3", {}, t.title), h("p", { class: "muted small" }, t.desc),
          h("div", { class: "deck-actions" },
            h("button", { class: "btn", onclick: (e) => run(e.currentTarget, () => downloadDeck(t.deck)) }, "Скачать .pptx"),
            h("button", { class: "btn ghost", onclick: (e) => run(e.currentTarget, () => startLive(ctx, t.deck)) }, "Провести live")))))));
}