// A light / dark / black-and-white switch that every built site gets, whatever the AI wrote.
//
// It does not depend on `dark:` classes (generated code rarely has them everywhere). Instead the
// <html> element gets a CSS filter: `invert + hue-rotate` gives a dark version of a light site (and
// a light version of a dark one), `grayscale` gives black and white. Pictures, the WhatsApp button
// and the switch itself are filtered back so they keep their real colors. A filter on the root
// element does not move `position: fixed` elements, so sticky navbars keep working.
//
// The widget is plain HTML + CSS + JS so it works in the preview, on a share link and in the
// exported site alike. It is controlled by `themeSwitch` in /site.json (on by default).

export const THEME_SWITCH_CSS = String.raw`
html[data-lv-theme=flip]{filter:invert(1) hue-rotate(180deg)}
html[data-lv-theme=bw]{filter:grayscale(1) contrast(1.04)}
html[data-lv-theme=flip] img,html[data-lv-theme=flip] video,html[data-lv-theme=flip] picture,html[data-lv-theme=flip] canvas,html[data-lv-theme=flip] iframe,html[data-lv-theme=flip] [style*="background-image"],html[data-lv-theme=flip] [data-lv-switch],html[data-lv-theme=flip] [data-lv-keep]{filter:invert(1) hue-rotate(180deg)}
[data-lv-switch=btn]{position:fixed;left:18px;bottom:18px;z-index:2147483001;width:44px;height:44px;border-radius:50%;border:1px solid rgba(128,128,128,.45);background:#fff;color:#111;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.25);padding:0;font:inherit}
[data-lv-switch=btn]:hover{transform:scale(1.06)}
[data-lv-switch=menu]{position:fixed;left:18px;bottom:72px;z-index:2147483001;min-width:168px;padding:6px;border-radius:14px;background:#fff;color:#111;border:1px solid rgba(0,0,0,.12);box-shadow:0 12px 32px rgba(0,0,0,.28);font:500 13px/1.2 system-ui,sans-serif;display:none}
[data-lv-switch=menu][data-open=true]{display:block}
[data-lv-switch=menu] button{display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;border-radius:9px;background:transparent;color:inherit;font:inherit;cursor:pointer;text-align:left}
[data-lv-switch=menu] button:hover{background:rgba(0,0,0,.06)}
[data-lv-switch=menu] button[aria-checked=true]{background:#111;color:#fff}
[data-lv-switch=menu] i{display:inline-block;width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,.7)}
`;

export const THEME_SWITCH_JS = String.raw`
(function () {
  if (window.__lvThemeSwitch) return;
  window.__lvThemeSwitch = true;
  var KEY = "lv-theme";
  var mem = "base";
  var root = document.documentElement;
  function load() { try { return localStorage.getItem(KEY) || mem; } catch (e) { return mem; } }
  function save(v) { mem = v; try { localStorage.setItem(KEY, v); } catch (e) {} }
  function apply(v) {
    if (v === "base") root.removeAttribute("data-lv-theme"); else root.setAttribute("data-lv-theme", v);
  }
  apply(load());

  // Is the site dark by design? Look at the first opaque background near the left edge of the screen.
  function baseIsDark() {
    var els = document.elementsFromPoint(8, Math.round(window.innerHeight * 0.4));
    for (var i = 0; i < els.length; i++) {
      if (els[i].hasAttribute && els[i].hasAttribute("data-lv-switch")) continue;
      var m = getComputedStyle(els[i]).backgroundColor.match(/[\d.]+/g);
      if (m && m.length >= 3 && (m.length < 4 || parseFloat(m[3]) > 0.5)) {
        return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 < 0.45;
      }
    }
    return false;
  }

  function build() {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("data-lv-switch", "btn");
    btn.setAttribute("aria-label", "Theme: light, dark or black and white");
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>';
    var menu = document.createElement("div");
    menu.setAttribute("data-lv-switch", "menu");
    menu.setAttribute("role", "radiogroup");
    menu.setAttribute("aria-label", "Theme");
    document.body.appendChild(menu);
    document.body.appendChild(btn);

    function render() {
      var dark = baseIsDark();
      var cur = load();
      var items = [
        { id: "base", label: dark ? "Dark" : "Light", dot: dark ? "#111" : "#fff" },
        { id: "flip", label: dark ? "Light" : "Dark", dot: dark ? "#fff" : "#111" },
        { id: "bw", label: "Black & white", dot: "linear-gradient(90deg,#fff 50%,#111 50%)" },
      ];
      menu.innerHTML = "";
      items.forEach(function (it) {
        var b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(cur === it.id));
        b.innerHTML = '<i style="background:' + it.dot + '"></i>';
        b.appendChild(document.createTextNode(it.label));
        b.addEventListener("click", function () { save(it.id); apply(it.id); render(); close(); });
        menu.appendChild(b);
      });
    }
    function open() { render(); menu.setAttribute("data-open", "true"); btn.setAttribute("aria-expanded", "true"); }
    function close() { menu.removeAttribute("data-open"); btn.setAttribute("aria-expanded", "false"); }
    btn.addEventListener("click", function (e) { e.stopPropagation(); menu.getAttribute("data-open") ? close() : open(); });
    document.addEventListener("click", function (e) { if (!menu.contains(e.target)) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }

  if (document.body) build(); else document.addEventListener("DOMContentLoaded", build);
})();
`;
