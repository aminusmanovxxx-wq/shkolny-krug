// Сборка .pptx прямо в браузере (библиотека лежит в libs/, без CDN).
const C = { ink: "3B2314", amber: "FFB84D", orange: "FF8A3D", deep: "D9480F", paper: "FFFAF4", text: "5E3A22", cream: "FFF1E0" };

let loading;
function loadLib() {
  if (window.PptxGenJS) return Promise.resolve();
  loading ||= new Promise((res, rej) => {
    const el = document.createElement("script");
    el.src = "libs/pptxgen.bundle.js";
    el.onload = res;
    el.onerror = () => {
      loading = null;
      rej(new Error("Не удалось загрузить генератор презентаций"));
    };
    document.head.append(el);
  });
  return loading;
}

export async function buildPptx(deck) {
  await loadLib();
  const P = new window.PptxGenJS();
  P.layout = "LAYOUT_WIDE"; // 13.33 x 7.5
  P.title = deck.title;
  P.author = "Школьный круг · Верхнеуслонская СОШ";
  const font = "Arial";

  // Титульный
  const t = P.addSlide();
  t.background = { color: C.cream };
  t.addShape(P.ShapeType.ellipse, { x: 8.4, y: -1.6, w: 7.2, h: 7.2, fill: { color: C.orange, transparency: 65 }, line: { color: C.orange, width: 0 } });
  t.addShape(P.ShapeType.ellipse, { x: 10.2, y: 3.8, w: 4.6, h: 4.6, fill: { color: C.amber, transparency: 60 }, line: { color: C.amber, width: 0 } });
  t.addText("ШКОЛЬНЫЙ КРУГ · ВЕРХНЕУСЛОНСКАЯ СОШ", { x: 0.8, y: 0.6, w: 9, h: 0.4, fontFace: font, fontSize: 13, color: C.deep, bold: true, charSpacing: 3 });
  t.addText(deck.title, { x: 0.8, y: 2.1, w: 7.4, h: 2.4, fontFace: font, fontSize: 44, bold: true, color: C.ink, valign: "middle", fit: "shrink" });
  const meta = [deck.subject, deck.grades && deck.grades + " классы"].filter(Boolean).join(" · ");
  if (meta) t.addText(meta, { x: 0.8, y: 4.7, w: 9, h: 0.5, fontFace: font, fontSize: 20, color: C.deep, bold: true });

  deck.slides.forEach((sl, i) => {
    const s = P.addSlide();
    s.background = { color: C.paper };
    s.addShape(P.ShapeType.rect, { x: 0, y: 0, w: 0.28, h: 7.5, fill: { color: C.orange }, line: { color: C.orange, width: 0 } });
    s.addText(`${deck.title}  ·  ${i + 1}`, { x: 0.8, y: 6.95, w: 11, h: 0.3, fontFace: font, fontSize: 10, color: "A07E66" });

    if (sl.type === "poll") {
      s.addText("ВОПРОС КЛАССУ", { x: 0.8, y: 0.5, w: 6, h: 0.4, fontFace: font, fontSize: 13, bold: true, color: C.deep, charSpacing: 3 });
      s.addText(sl.question, { x: 0.8, y: 0.95, w: 11.7, h: 1.5, fontFace: font, fontSize: 34, bold: true, color: C.ink, valign: "top", fit: "shrink" });
      sl.options.forEach((o, k) => {
        const y = 2.75 + k * 0.62;
        s.addShape(P.ShapeType.roundRect, { x: 0.8, y, w: 0.5, h: 0.5, rectRadius: 0.12, fill: { color: C.deep }, line: { color: C.deep, width: 0 } });
        s.addText(String.fromCharCode(65 + k), { x: 0.8, y, w: 0.5, h: 0.5, fontFace: font, fontSize: 16, bold: true, color: "FFFFFF", align: "center", valign: "middle" });
        s.addText(o, { x: 1.5, y, w: 10.6, h: 0.5, fontFace: font, fontSize: 22, color: C.text, valign: "middle", fit: "shrink" });
      });
    } else {
      s.addText(sl.title, { x: 0.8, y: 0.5, w: 11.7, h: 1.2, fontFace: font, fontSize: 34, bold: true, color: C.ink, valign: "top", fit: "shrink" });
      if (sl.bullets.length) {
        const size = sl.bullets.length > 6 || sl.bullets.some((b) => b.length > 90) ? 20 : 26;
        s.addText(
          sl.bullets.map((b) => ({ text: b, options: { bullet: { indent: 24 }, breakLine: true, paraSpaceAfter: 10 } })),
          { x: 0.8, y: 1.9, w: 11.7, h: 4.8, fontFace: font, fontSize: size, color: C.text, valign: "top", fit: "shrink" }
        );
      }
    }
    if (sl.note) s.addNotes(sl.note);
  });

  return P.write({ outputType: "blob" });
}