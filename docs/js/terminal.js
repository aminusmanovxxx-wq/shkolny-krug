// Терминал «Школьного круга». Доступен на любом экране, в том числе при регистрации.
// Команды: /help /whoami /status /admin /emergency /clear
// Привилегированные команды просят мастер-пароль, и его проверяет СЕРВЕР
// (правила Firestore сверяют его с закрытым документом secrets/keys).
import { h, fmtDate } from "./util.js";

const MAX_FAILS = 5;
const LOCK_MS = 60_000;

export function initTerminal(ctx) {
  const out = h("div", { class: "term-out", role: "log", "aria-live": "polite" });
  const prompt = h("span", { class: "term-prompt" }, "›");
  const input = h("input", { class: "term-in", autocomplete: "off", autocapitalize: "off", spellcheck: false, "aria-label": "Команда" });
  const form = h("form", { class: "term-form" }, prompt, input);
  const panel = h("section", { class: "term", hidden: true, "aria-label": "Терминал" },
    h("header", { class: "term-head" },
      h("b", {}, "Терминал · Школьный круг"),
      h("button", { type: "button", class: "term-x", "aria-label": "Закрыть", onclick: () => toggle(false) }, "×")),
    out, form);
  const fab = h("button", { class: "term-fab", type: "button", "aria-label": "Открыть терминал", onclick: () => toggle() },
    h("span", { class: "term-glyph" }, ">_"), h("b", {}, "Терминал"));
  document.body.append(fab, panel);

  const history = [];
  let hIdx = 0;
  let waiting = null; // ожидание пароля
  let fails = 0;
  let lockUntil = 0;
  let greeted = false;

  const print = (text, cls = "out") => {
    const line = h("div", { class: "line " + cls }, text);
    out.append(line);
    out.scrollTop = out.scrollHeight;
  };

  function toggle(force) {
    const open = force ?? panel.hidden;
    panel.hidden = !open;
    fab.classList.toggle("on", open);
    if (open) {
      if (!greeted) {
        greeted = true;
        print("Терминал. /help — список команд.", "info");
      }
      setTimeout(() => input.focus(), 30);
    }
  }

  function askPassword(label = "пароль:", type = "password") {
    return new Promise((resolve) => {
      waiting = resolve;
      input.type = type;
      input.value = "";
      prompt.textContent = label;
      input.focus();
    });
  }
  function endPassword(val) {
    const r = waiting;
    waiting = null;
    input.type = "text";
    input.value = "";
    prompt.textContent = "›";
    if (r) r(val);
  }

  const denied = (e) => e && (/permission|insufficient/i.test(e.code || "") || /permission|insufficient/i.test(e.message || ""));
  const signedIn = () => {
    if (ctx.me) return true;
    print("Сначала войдите в аккаунт (или зарегистрируйтесь), затем повторите команду. Терминал остаётся открытым.", "err");
    return false;
  };
  const locked = () => {
    const left = Math.ceil((lockUntil - Date.now()) / 1000);
    if (left > 0) {
      print(`Слишком много неверных паролей. Подождите ${left} с.`, "err");
      return true;
    }
    return false;
  };

  // Выполнить «квитанцию» с паролем + связанные записи одним пакетом.
  // Возвращает true/false (false — неверный пароль или отмена).
  async function withPassword(cmd, extraOps = []) {
    if (locked()) return false;
    const key = await askPassword();
    if (key == null) {
      print("Отменено.", "info");
      return false;
    }
    print("••••••••", "cmd");
    const uid = ctx.me.uid;
    try {
      await ctx.db.batch([{ type: "set", path: "commands/" + uid, data: { cmd, key, at: Date.now() } }, ...extraOps]);
      fails = 0;
      return true;
    } catch (e) {
      if (denied(e)) {
        fails++;
        if (fails >= MAX_FAILS) {
          lockUntil = Date.now() + LOCK_MS;
          fails = 0;
          print("Неверный пароль. Доступ к командам заблокирован на минуту.", "err");
        } else {
          print(`Неверный пароль или нет прав. Попыток осталось: ${MAX_FAILS - fails}.`, "err");
        }
        return false;
      }
      throw e;
    } finally {
      ctx.db.del("commands/" + uid).catch(() => {}); // квитанция с паролем не должна храниться
    }
  }

  const cmds = {
    help() {
      print(
        [
          "/status           список учителей и учеников с ID (админ + пароль)",
          "/admin            запросить права администратора (пароль)",
          "/emergency        включить/выключить аварийный режим (админ + пароль)",
          "/emergency on Причина   включить с указанием причины (без текста — спросит)",
          "/emergency off   выключить",
          "/whoami          кто вы и ваш ID",
          "/clear           очистить экран",
        ].filter(Boolean).join("\n"),
        "out"
      );
    },
    clear() {
      out.replaceChildren();
    },
    whoami() {
      const m = ctx.me;
      if (!m) return print("Вы не вошли.", "out");
      const role = m.admin ? "администратор" : m.role === "teacher" ? "учитель" : m.role === "student" ? "ученик" : "без роли";
      print(`${m.name}\nроль: ${role}\nID: ${m.uid}`, "out");
    },
    async status() {
      if (!signedIn()) return;
      if (!ctx.me.admin) return print("Нет доступа: список доступен только администратору. Получить права: /admin", "err");
      if (!(await withPassword("verify"))) return;
      const users = await ctx.db.list("users");
      const by = (r) => users.filter((u) => u.role === r).sort((a, b) => (a.name || "").localeCompare(b.name || "", "ru"));
      const st = { approved: "допущен", pending: "ждёт", rejected: "отклонён" };
      const fmt = (u) => `  ${u.id}\n    ${u.name}${u.cls ? " · " + u.cls : ""} · ${st[u.status] || u.status} · ${fmtDate(u.createdAt)}`;
      const t = by("teacher");
      const s = by("student");
      print(
        [
          `Режим: ${ctx.sys && ctx.sys.emergency ? "АВАРИЙНЫЙ" : "обычный"} · сервер: ${ctx.db.mode === "demo" ? "демо" : "облако"}`,
          `\nУчителя (${t.length})`,
          t.length ? t.map(fmt).join("\n") : "  —",
          `\nУченики (${s.length})`,
          s.length ? s.map(fmt).join("\n") : "  —",
        ].join("\n"),
        "ok"
      );
    },
    async admin() {
      if (!signedIn()) return;
      if (ctx.me.admin) return print("Вы уже администратор.", "info");
      if (await withPassword("admin", [{ type: "set", path: "admins/" + ctx.me.uid, data: { at: Date.now() } }])) {
        print("Готово. Вы администратор — страница обновится.", "ok");
      }
    },
    async emergency(args) {
      if (!signedIn()) return;
      if (!ctx.me.admin) return print("Нужны права администратора. Получить: /admin", "err");
      const cur = !!(ctx.sys && ctx.sys.emergency);
      let target = !cur;
      let rest = args;
      if (args[0] === "on") { target = true; rest = args.slice(1); }
      else if (args[0] === "off") { target = false; rest = args.slice(1); }
      if (target === cur) return print(`Аварийный режим уже ${cur ? "включён" : "выключен"}.`, "info");
      let message = "";
      if (target) {
        message = rest.join(" ").trim();
        if (!message) {
          const r = await askPassword("причина:", "text");
          if (r == null) return print("Отменено.", "info");
          message = r.trim();
        }
        message = message.slice(0, 200) || "Идёт обновление системы. Скоро всё заработает.";
      }
      print(target ? "Включаем аварийный режим: опросы, live и заказы закроются для всех, кроме админа." : "Выключаем аварийный режим.", "info");
      const ok = await withPassword(target ? "emergency_on" : "emergency_off", [
        { type: "set", path: "settings/system", data: { emergency: target, message, by: ctx.me.uid, at: Date.now() } },
      ]);
      if (ok) print(target ? "Аварийный режим ВКЛЮЧЁН." : "Аварийный режим выключен. Всё работает как обычно.", "ok");
    },
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = input.value;
    if (waiting) return endPassword(raw);
    const text = raw.trim();
    input.value = "";
    if (!text) return;
    history.push(text);
    hIdx = history.length;
    print("› " + text, "cmd");
    if (!text.startsWith("/")) return print("Команды начинаются с «/». Введите /help", "err");
    const [name, ...args] = text.slice(1).split(/\s+/);
    const fn = cmds[name.toLowerCase()];
    if (!fn) return print(`Неизвестная команда «/${name}». Введите /help`, "err");
    try {
      await fn(args.map((a) => a.toLowerCase() === "on" || a.toLowerCase() === "off" ? a.toLowerCase() : a));
    } catch (err) {
      console.error(err);
      print("Ошибка: " + (err.message || "не удалось выполнить"), "err");
    } finally {
      input.focus();
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (waiting) endPassword(null);
      else toggle(false);
    } else if (!waiting && e.key === "ArrowUp" && history.length) {
      e.preventDefault();
      hIdx = Math.max(0, hIdx - 1);
      input.value = history[hIdx] || "";
    } else if (!waiting && e.key === "ArrowDown") {
      e.preventDefault();
      hIdx = Math.min(history.length, hIdx + 1);
      input.value = history[hIdx] || "";
    }
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "`") { e.preventDefault(); toggle(); }
  });

  return { toggle, print };
}