import { createBackend } from "./db.js";
import { h } from "./util.js";
import { SCHOOL } from "./config.js";
import { flags } from "./state.js";
import { initTerminal } from "./terminal.js";
import { authView, completeProfileView, pendingView } from "./views/auth.js";
import { libraryView } from "./views/library.js";
import { ordersView } from "./views/orders.js";
import { pollsView } from "./views/polls.js";
import { liveListView, hostView, watchView } from "./views/live.js";
import { adminView } from "./views/admin.js";

const root = document.getElementById("app");
const emergEl = document.getElementById("emerg");
let db = null;
let me = null;
let authed = false;
let sys = { emergency: false, message: "" };
let cleanups = [];
let unsubs = [];
let authToken = 0;
let lastSig = "";

const ctx = {
  get me() { return me; },
  get db() { return db; },
  get sys() { return sys; },
  demoNote: false,
  sub(fn) { cleanups.push(fn); return fn; },
  go(p) { location.hash = "#" + p; },
  refresh() { render(); },
};

const loader = () => h("div", { class: "loader" }, h("div", { class: "orbit-status" }, h("i"), h("i"), h("i")));
const ROLE_LABEL = { admin: "Администратор", teacher: "Учитель", student: "Ученик" };

function derive() {
  const p = me.profile;
  me.role = me.admin ? "admin" : p ? p.role : null;
  me.canTeach = me.admin || me.role === "teacher";
  me.name = (p && p.name) || me.email;
}
const sig = () =>
  me
    ? [me.admin, me.profile === undefined ? "u" : me.profile ? me.profile.status + me.profile.role + me.profile.cls : "n"].join("|")
    : "out";

// В аварийном режиме всё, кроме загруженных презентаций, закрыто (для всех, кроме админа)
const locked = () => sys.emergency && !(me && me.admin);

function navItems() {
  if (locked()) return [["library", me.canTeach ? "Библиотека" : "Презентации"]];
  const base = me.canTeach
    ? [["library", "Библиотека"], ["orders", "Заказы"], ["polls", "Опросы"], ["live", "Live"]]
    : [["polls", "Опросы"], ["live", "Live"]];
  if (me.admin) base.push(["admin", "Админ"]);
  return base;
}

function routeView(seg) {
  const items = navItems();
  const allowed = items.map((x) => x[0]);
  const first = seg[0] || allowed[0];
  if (!allowed.includes(first)) {
    ctx.go("/" + allowed[0]);
    return null;
  }
  switch (first) {
    case "library": return libraryView(ctx);
    case "orders": return ordersView(ctx);
    case "polls": return pollsView(ctx);
    case "admin": return adminView(ctx);
    case "live":
      if (seg[1] && seg[2] === "host") return hostView(ctx, seg[1]);
      if (seg[1]) return watchView(ctx, seg[1]);
      return liveListView(ctx);
  }
}

function shell(seg) {
  const view = routeView(seg);
  if (!view) return null;
  const first = seg[0] || navItems()[0][0];
  const nav = h("nav", { class: "nav" }, navItems().map(([k, label]) =>
    h("a", { href: "#/" + k, class: first === k ? "on" : "" }, label)));
  return h("div", { class: "shell" },
    h("header", { class: "top" },
      h("a", { class: "brand", href: "#/" }, h("span", { class: "logo-mark" }), h("span", {}, SCHOOL.short)),
      nav,
      h("div", { class: "me" },
        h("div", {}, h("b", {}, me.name), h("small", {}, ROLE_LABEL[me.role] + (me.profile && me.profile.cls ? " · " + me.profile.cls : ""))),
        h("button", { class: "btn ghost sm", onclick: () => db.signOut() }, "Выйти"))),
    h("main", { class: "view" }, view));
}

function paintEmergency() {
  document.documentElement.classList.toggle("emergency", sys.emergency);
  if (!sys.emergency) return emergEl.replaceChildren();
  const admin = me && me.admin;
  emergEl.replaceChildren(
    h("div", { class: "emerg-bar" },
      h("b", {}, "⚠ АВАРИЙНЫЙ РЕЖИМ"),
      h("span", {}, sys.message ? "Причина: " + sys.message : "Идёт обновление системы."),
      h("small", {}, admin ? "" : "Опросы, live и заказы временно закрыты. Доступны загруженные презентации.")));
}

function render() {
  cleanups.splice(0).forEach((f) => { try { f(); } catch {} });
  lastSig = sig();
  paintEmergency();
  if (!authed || flags.registering) return root.replaceChildren(loader());
  if (!me) return root.replaceChildren(authView(ctx));
  if (me.admin === undefined || me.profile === undefined) return root.replaceChildren(loader());
  if (!me.admin && me.profile === null) return root.replaceChildren(completeProfileView(ctx));
  if (!me.admin && me.profile.status !== "approved") return root.replaceChildren(pendingView(ctx));
  const seg = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const node = shell(seg);
  if (node) {
    root.replaceChildren(node);
    const v = root.querySelector(".view");
    const on = root.querySelector(".nav a.on");
    if (on) on.scrollIntoView({ inline: "center", block: "nearest" });
    if (v) { v.classList.add("fresh"); setTimeout(() => v.classList.remove("fresh"), 1100); }
    window.scrollTo(0, 0);
  }
}

async function boot() {
  root.replaceChildren(loader());
  try {
    db = await createBackend();
  } catch (e) {
    console.error(e);
    root.replaceChildren(h("div", { class: "auth-wrap" }, h("div", { class: "card" }, h("h2", {}, "Сервер недоступен"), h("p", { class: "muted" }, "Не удалось подключиться. Проверьте интернет и js/config.js."))));
    return;
  }
  ctx.demoNote = db.mode === "demo";
  window.addEventListener("hashchange", render);
  initTerminal(ctx);

  // состояние системы видно всем (в том числе до входа)
  db.watchDoc("settings/system", (d) => {
    const next = { emergency: !!(d && d.emergency), message: (d && d.message) || "" };
    const changed = next.emergency !== sys.emergency || next.message !== sys.message;
    sys = next;
    if (changed && authed) render();
    else paintEmergency();
  });

  db.onAuth((u) => {
    const t = ++authToken;
    unsubs.splice(0).forEach((f) => f());
    if (!u) {
      me = null;
      authed = true;
      return render();
    }
    me = { uid: u.uid, email: u.email, admin: undefined, profile: undefined };
    authed = true;
    const upd = () => {
      if (t !== authToken || !me) return;
      derive();
      if (sig() !== lastSig) render();
    };
    // права админа и профиль наблюдаем вживую: /admin срабатывает без перезагрузки
    unsubs.push(db.watchDoc("admins/" + u.uid, (d) => { if (t === authToken && me) { me.admin = !!d; upd(); } }));
    unsubs.push(db.watchDoc("users/" + u.uid, (p, err) => { if (t === authToken && me) { me.profile = err ? null : p; upd(); } }));
    render();
  });
}

window.addEventListener("unhandledrejection", (e) => console.error("unhandled", e.reason));
boot();