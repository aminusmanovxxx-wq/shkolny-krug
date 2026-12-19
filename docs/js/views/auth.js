import { h, run, normCls, CLS_RE } from "../util.js";
import { SCHOOL } from "../config.js";
import { flags } from "../state.js";

const CODE_RE = /^[A-Z0-9-]{6,24}$/;

function profileFields(withAccount) {
  const clsRow = h("label", { class: "field", id: "cls-row" }, h("span", {}, "Класс"),
    h("input", { name: "cls", maxLength: 4, autocomplete: "off" }));
  const codeRow = h("label", { class: "field", id: "code-row", hidden: true }, h("span", {}, "Код активации учителя"),
    h("input", { name: "code", maxLength: 24, autocomplete: "off", autocapitalize: "characters" }));
  const roleBox = h("div", { class: "seg" },
    h("label", {}, h("input", { type: "radio", name: "role", value: "student", checked: true }), h("span", {}, "Ученик")),
    h("label", {}, h("input", { type: "radio", name: "role", value: "teacher" }), h("span", {}, "Учитель")));
  roleBox.addEventListener("change", (e) => {
    const teacher = e.target.value === "teacher";
    clsRow.hidden = teacher;
    codeRow.hidden = !teacher;
  });
  return [
    h("label", { class: "field" }, h("span", {}, "Фамилия и имя"),
      h("input", { name: "fio", required: true, maxLength: 80, autocomplete: "name" })),
    roleBox,
    clsRow,
    codeRow,
    withAccount && h("label", { class: "field" }, h("span", {}, "Почта"),
      h("input", { name: "email", type: "email", required: true, autocomplete: "email", })),
    withAccount && h("label", { class: "field" }, h("span", {}, "Пароль (от 6 символов)"),
      h("input", { name: "password", type: "password", required: true, minLength: 6, autocomplete: "new-password" })),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "consent" }),
      h("span", {}, "Согласен(на) на обработку фамилии, имени и класса для работы школьного портала. Ученикам до 14 лет нужно согласие родителей.")),
  ];
}

function readProfile(f) {
  const name = f.elements.fio.value.trim().replace(/\s+/g, " ");
  const role = f.elements.role.value;
  if (name.split(" ").length < 2) throw new Error("Введите фамилию и имя");
  let cls = "";
  let code = "";
  if (role === "student") {
    cls = normCls(f.elements.cls.value);
    if (!CLS_RE.test(cls)) throw new Error("Укажите класс, например 7А или 10");
  } else {
    code = f.elements.code.value.trim().toUpperCase().replace(/\s+/g, "");
    if (!CODE_RE.test(code)) throw new Error("Введите код активации, который выдал администратор");
  }
  if (!f.elements.consent.checked) throw new Error("Нужно согласие на обработку данных");
  return { name, role, cls, code };
}

// Ученик — заявка (ждёт админа). Учитель — сразу допущен, но код гасится атомарно в том же пакете.
async function createProfile(db, uid, email, prof) {
  const base = { name: prof.name, role: prof.role, cls: prof.cls, email: email.toLowerCase(), createdAt: Date.now() };
  if (prof.role === "teacher") {
    await db.batch([
      { type: "set", path: "users/" + uid, data: { ...base, status: "approved", code: prof.code } },
      { type: "merge", path: "teacherCodes/" + prof.code, data: { used: true, usedBy: uid, usedAt: Date.now() } },
    ]);
  } else {
    await db.set("users/" + uid, { ...base, status: "pending" });
  }
}

const BAD_CODE = "Неверный или уже использованный код активации. Попросите новый у администратора.";

export function authView(ctx) {
  const { db } = ctx;
  let mode = "login";
  const card = h("div", { class: "card auth-card" });

  const paint = () => {
    const login = mode === "login";
    const form = h("form", { class: "stack" },
      login
        ? [
            h("label", { class: "field" }, h("span", {}, "Почта"), h("input", { name: "email", type: "email", required: true, autocomplete: "username" })),
            h("label", { class: "field" }, h("span", {}, "Пароль"), h("input", { name: "password", type: "password", required: true, autocomplete: "current-password" })),
          ]
        : profileFields(true),
      h("button", { class: "btn big", type: "submit" }, login ? "Войти" : "Зарегистрироваться"));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const btn = form.querySelector("button[type=submit]");
      run(btn, async () => {
        const email = form.elements.email.value.trim();
        const password = form.elements.password.value;
        if (login) return db.signIn(email, password);
        const prof = readProfile(form);
        flags.registering = true;
        try {
          const { uid } = await db.signUp(email, password);
          try {
            await createProfile(db, uid, email, prof);
          } catch (e) {
            if (prof.role === "teacher") {
              await db.deleteAccount().catch(() => {});
              throw new Error(BAD_CODE);
            }
            throw e;
          }
        } finally {
          flags.registering = false;
          ctx.refresh();
        }
      });
    });
    card.replaceChildren(
      h("div", { class: "tabs" },
        h("button", { class: "tab" + (login ? " on" : ""), type: "button", onclick: () => { mode = "login"; paint(); } }, "Вход"),
        h("button", { class: "tab" + (!login ? " on" : ""), type: "button", onclick: () => { mode = "reg"; paint(); } }, "Регистрация")),
      form);
  };
  paint();

  return h("div", { class: "auth-wrap" },
    h("div", { class: "hero" },
      h("div", { class: "scene", "aria-hidden": "true" }, h("i", { class: "ring r2" }, h("b")), h("i", { class: "ring r3" }, h("b")), h("i", { class: "ring r1" }, h("b")), h("div", { class: "core" })),
      h("h1", {}, SCHOOL.short),
      h("p", { class: "lead" }, SCHOOL.name + " · закрытый портал для учителей и учеников")),
    card
  );
}

// Если аккаунт есть, а профиля нет (например, оборвалась связь при регистрации)
export function completeProfileView(ctx) {
  const form = h("form", { class: "stack" }, profileFields(false), h("button", { class: "btn big", type: "submit" }, "Отправить"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(form.querySelector("button[type=submit]"), async () => {
      const prof = readProfile(form);
      try {
        await createProfile(ctx.db, ctx.me.uid, ctx.me.email, prof);
      } catch (err) {
        throw prof.role === "teacher" ? new Error(BAD_CODE) : err;
      }
    });
  });
  return h("div", { class: "auth-wrap" },
    h("div", { class: "card auth-card" }, h("h2", {}, "Почти готово"), null, form,
      h("button", { class: "btn ghost", onclick: () => ctx.db.signOut() }, "Выйти")));
}

export function pendingView(ctx) {
  const rejected = ctx.me.profile && ctx.me.profile.status === "rejected";
  return h("div", { class: "auth-wrap" },
    h("div", { class: "card auth-card center" },
      h("div", { class: "orbit-status" + (rejected ? " bad" : "") }, h("i"), h("i"), h("i")),
      h("h2", {}, rejected ? "Заявка отклонена" : "Заявка на проверке"),
      h("p", { class: "muted" },
        rejected
          ? "Администратор не подтвердил доступ. Если это ошибка — обратитесь в школу."
          : "Администратор школы скоро её рассмотрит. Эта страница обновится сама, когда доступ откроют."),
      h("p", { class: "small" }, ctx.me.profile ? `${ctx.me.profile.name} · ${ctx.me.profile.role === "teacher" ? "учитель" : "ученик " + ctx.me.profile.cls}` : ""),
      h("button", { class: "btn ghost", onclick: () => ctx.db.signOut() }, "Выйти")));
}