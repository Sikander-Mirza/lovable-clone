import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SITE, parseSite, seoTags, serializeSite, whatsappHref, whatsappWidget } from "../lib/site";

test("missing or broken site.json gives safe defaults", () => {
  assert.deepEqual(parseSite({}), DEFAULT_SITE);
  assert.deepEqual(parseSite({ "/site.json": "nope" }), DEFAULT_SITE);
});

test("settings are sanitized: bad urls dropped, number reduced to digits, lang validated", () => {
  const s = parseSite({
    "/site.json": JSON.stringify({
      seo: { title: "  Noor Coffee  ", image: "javascript:alert(1)", url: "https://noor.example/", lang: "<x>" },
      whatsapp: { enabled: true, number: "+92 300-123 4567", message: "" },
    }),
  });
  assert.equal(s.seo.title, "Noor Coffee");
  assert.equal(s.seo.image, "");
  assert.equal(s.seo.url, "https://noor.example/");
  assert.equal(s.seo.lang, "en");
  assert.equal(s.whatsapp.number, "923001234567");
  assert.ok(s.whatsapp.message.length > 0);
});

test("seo tags escape content and include og/twitter tags", () => {
  const html = seoTags({ title: 'Cafe "Noor" <b>', description: "Best & freshest", image: "https://x.test/a.jpg", url: "https://x.test/", lang: "en" }, "Fallback");
  assert.match(html, /<title>Cafe &quot;Noor&quot; &lt;b&gt;<\/title>/);
  assert.match(html, /name="description" content="Best &amp; freshest"/);
  assert.match(html, /og:image" content="https:\/\/x.test\/a.jpg"/);
  assert.match(html, /summary_large_image/);
  assert.ok(!html.includes("<b>"));
  assert.match(seoTags({ ...DEFAULT_SITE.seo }, "Fallback"), /<title>Fallback<\/title>/);
});

test("the WhatsApp widget only renders when enabled with a plausible number", () => {
  const on = { enabled: true, number: "923001234567", message: "Hi there & welcome" };
  assert.match(whatsappHref(on), /^https:\/\/wa\.me\/923001234567\?text=Hi%20there%20%26%20welcome$/);
  assert.match(whatsappWidget(on), /wa\.me\/923001234567/);
  assert.equal(whatsappWidget({ ...on, enabled: false }), "");
  assert.equal(whatsappWidget({ ...on, number: "123" }), "");
});

test("serialize round-trips through parse", () => {
  const s = { ...DEFAULT_SITE, seo: { ...DEFAULT_SITE.seo, title: "T", lang: "ur" } };
  assert.deepEqual(parseSite({ "/site.json": serializeSite(s) }), s);
});

import { htmlAttrs, isRtl, scriptFontCss, scriptFontLink } from "../lib/site";

test("Urdu and Arabic pages are right-to-left with a script font; English is untouched", () => {
  assert.equal(htmlAttrs("ur"), 'lang="ur" dir="rtl"');
  assert.equal(htmlAttrs("en"), 'lang="en"');
  assert.ok(isRtl("ar") && isRtl("he") && !isRtl("hi") && !isRtl("en"));
  assert.match(scriptFontLink("ur"), /Noto\+Nastaliq\+Urdu/);
  assert.match(scriptFontCss("ar"), /Noto Sans Arabic/);
  assert.equal(scriptFontLink("en"), "");
  assert.equal(scriptFontCss("en"), "");
});

import { themeSwitchWidget } from "../lib/site";
import { buildPreviewDoc } from "../lib/previewDoc";
import { toRepoFiles } from "../lib/exportProject";

test("every site gets the light/dark/black-and-white switch unless it is turned off", () => {
  assert.equal(parseSite({}).themeSwitch, true);
  assert.equal(parseSite({ "/site.json": JSON.stringify({ seo: {} }) }).themeSwitch, true);
  assert.equal(parseSite({ "/site.json": JSON.stringify({ themeSwitch: false }) }).themeSwitch, false);
  assert.equal(themeSwitchWidget(false), "");
  const w = themeSwitchWidget(true);
  assert.match(w, /html\[data-lv-theme=flip\]\{filter:invert\(1\) hue-rotate\(180deg\)\}/);
  assert.match(w, /grayscale\(1\)/);
  assert.ok(!w.includes("</script><script"), "one script");
});

test("the switch is in the preview document and in the exported index.html, and off when disabled", () => {
  const files = { "/App.js": "export default function App(){ return <p>hi</p>; }" };
  assert.match(buildPreviewDoc(files), /data-lv-switch=btn/);
  assert.match(toRepoFiles(files, "x")["index.html"], /data-lv-switch=btn/);
  const off = { ...files, "/site.json": JSON.stringify({ themeSwitch: false }) };
  assert.ok(!buildPreviewDoc(off).includes("data-lv-switch=btn"));
  assert.ok(!toRepoFiles(off, "x")["index.html"].includes("data-lv-switch=btn"));
});
