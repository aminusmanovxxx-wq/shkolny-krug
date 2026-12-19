// Формат презентации, проверка и шаблоны.
//
// deck = { title, subject, grades, slides: [
//   { type:"slide", title, bullets:[...], note? },
//   { type:"poll",  question, options:[2..6] }
// ] }

export const SCHEMA_EXAMPLE = `{
  "title": "Тема урока",
  "subject": "Предмет",
  "grades": "5–6",
  "slides": [
    { "type": "slide", "title": "Заголовок слайда", "bullets": ["Тезис 1", "Тезис 2"], "note": "Заметка учителю" },
    { "type": "poll", "question": "Вопрос классу?", "options": ["Вариант А", "Вариант Б", "Вариант В"] }
  ]
}`;

const s = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function normalizeDeck(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Презентация должна быть объектом JSON");
  const title = s(raw.title, 120);
  if (!title) throw new Error("Нет названия презентации (title)");
  if (!Array.isArray(raw.slides) || !raw.slides.length) throw new Error("Нет слайдов (slides)");
  if (raw.slides.length > 40) throw new Error("Слишком много слайдов (максимум 40)");
  const slides = raw.slides.map((sl, i) => {
    const n = i + 1;
    if (!sl || typeof sl !== "object") throw new Error(`Слайд ${n}: неверный формат`);
    if (sl.type === "poll") {
      const question = s(sl.question, 200);
      const options = (Array.isArray(sl.options) ? sl.options : []).map((o) => s(o, 100)).filter(Boolean);
      if (!question) throw new Error(`Слайд ${n}: нет вопроса`);
      if (options.length < 2 || options.length > 6) throw new Error(`Слайд ${n}: нужно от 2 до 6 вариантов`);
      return { type: "poll", question, options };
    }
    const t = s(sl.title, 140);
    if (!t) throw new Error(`Слайд ${n}: нет заголовка`);
    const bullets = (Array.isArray(sl.bullets) ? sl.bullets : []).map((b) => s(b, 260)).filter(Boolean).slice(0, 10);
    const out = { type: "slide", title: t, bullets };
    const note = s(sl.note, 500);
    if (note) out.note = note;
    return out;
  });
  return { title, subject: s(raw.subject, 60), grades: s(raw.grades, 20), slides };
}

// Слайды для live: первым идёт титульный
export function toLiveSlides(deck) {
  const meta = [deck.subject, deck.grades && deck.grades + " классы"].filter(Boolean).join(" · ");
  return [{ type: "slide", title: deck.title, bullets: meta ? [meta] : [] }, ...deck.slides.map(({ note, ...x }) => x)];
}

export const TEMPLATES = [
  {
    id: "lesson",
    title: "Шаблон урока",
    desc: "Цели, ход урока, проверка понимания, итоги",
    deck: {
      title: "Тема урока",
      subject: "Предмет",
      grades: "",
      slides: [
        { type: "slide", title: "Цели урока", bullets: ["Узнаем: …", "Научимся: …", "Сможем применить: …"], note: "Сформулируйте цели вместе с классом" },
        { type: "slide", title: "Вспомним прошлое", bullets: ["Главная мысль прошлого урока", "Вопрос для повторения"] },
        { type: "slide", title: "Новый материал", bullets: ["Понятие и определение", "Пример", "Контрпример"] },
        { type: "poll", question: "Всё ли понятно?", options: ["Да, могу объяснить другим", "Почти, есть вопросы", "Пока не разобрался"] },
        { type: "slide", title: "Практика", bullets: ["Задание 1", "Задание 2", "Задание повышенной сложности"] },
        { type: "slide", title: "Итоги", bullets: ["Что узнали", "Что осталось непонятным", "Домашнее задание"] },
      ],
    },
  },
  {
    id: "classhour",
    title: "Шаблон классного часа",
    desc: "Разговор, мнение класса, вывод",
    deck: {
      title: "Тема классного часа",
      subject: "Классный час",
      grades: "",
      slides: [
        { type: "slide", title: "О чём поговорим", bullets: ["Почему эта тема важна именно сейчас", "Правила разговора"] },
        { type: "poll", question: "Что вы думаете по теме?", options: ["Согласен", "Не согласен", "Затрудняюсь ответить"] },
        { type: "slide", title: "Ситуация для обсуждения", bullets: ["Описание ситуации", "Как поступить?"] },
        { type: "slide", title: "Наш общий вывод", bullets: ["Главное правило", "Что сделаем на этой неделе"] },
      ],
    },
  },
];