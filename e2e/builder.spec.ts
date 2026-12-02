import { expect, test } from "@playwright/test";
import { brandScale } from "../lib/theme";
import { CANNED_REPLY, KIT_REPLY, buildSite, mockAI } from "./helpers";

test.describe("landing page", () => {
  test("has a skip link, example prompts and a caption that follows the options", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("a.skip-link")).toHaveAttribute("href", "#main");

    await page.getByRole("button", { name: /specialty coffee roastery/i }).click();
    await expect(page.getByPlaceholder(/landing page for a coffee shop/i)).toHaveValue(/coffee roastery/i);

    await expect(page.getByText(/When you press Build, the AI will ask a few quick questions/)).toBeVisible();
    await page.getByRole("switch", { name: /Ask me questions first/i }).click();
    await expect(page.getByText(/When you press Build, the AI will show you a plan/)).toBeVisible();
  });

  test("every icon-only button has an accessible name", async ({ page }) => {
    await page.goto("/");
    const unnamed = await page.$$eval("button, a", (els) =>
      els.filter((e) => !(e.textContent?.trim() || e.getAttribute("aria-label") || e.getAttribute("title"))).length
    );
    expect(unnamed).toBe(0);
  });
});

/** The build is over and the page has reloaded once with the theme (the hero button shows the brand color). */
async function settled(page: import("@playwright/test").Page) {
  const hex = brandScale("#92400e")["600"];
  const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
  await expect(page.frameLocator('iframe[title="Preview"]').getByRole("button", { name: "Shop beans" })).toHaveCSS("background-color", rgb);
  await page.waitForTimeout(1500);
}

test.describe("motion kit (lovable-ui)", () => {
  test.beforeEach(async ({ page }) => {
    await mockAI(page, { reply: KIT_REPLY });
    await buildSite(page);
  });
  const frame = (page: import("@playwright/test").Page) => page.frameLocator('iframe[title="Preview"]');

  test("a section reveals on scroll and a counter counts up to its value", async ({ page }) => {
    const f = frame(page);
    await expect(f.getByRole("heading", { name: "Alive by design" })).toHaveCSS("opacity", "1", { timeout: 60_000 });
    // The stats are below the fold: invisible until scrolled to, then they fade in and count up.
    const stat = f.getByTestId("stat"); // Stagger animates its children directly (no wrapper box)
    await expect(stat).toHaveCSS("opacity", "0");
    await stat.scrollIntoViewIfNeeded();
    await expect(stat).toHaveCSS("opacity", "1", { timeout: 10_000 });
    await expect(stat).toContainText("1,200+", { timeout: 10_000 });
  });

  test("the navbar changes when the page scrolls", async ({ page }) => {
    const f = frame(page);
    const nav = f.getByTestId("nav");
    await expect(nav).toHaveClass(/bg-transparent/, { timeout: 60_000 });
    await f.getByText("How long does it take?").scrollIntoViewIfNeeded();
    await expect(nav).toHaveClass(/bg-white/);
  });

  test("the accordion opens one answer at a time", async ({ page }) => {
    const f = frame(page);
    const q1 = f.getByRole("button", { name: /How long does it take/ });
    const q2 = f.getByRole("button", { name: /Do you ship worldwide/ });
    await expect(q1).toHaveAttribute("aria-expanded", "true", { timeout: 60_000 });
    await q2.scrollIntoViewIfNeeded();
    await q2.click();
    await expect(q2).toHaveAttribute("aria-expanded", "true");
    await expect(q1).toHaveAttribute("aria-expanded", "false");
  });

  test("a carousel slide opens the lightbox, and Escape closes it", async ({ page }) => {
    const f = frame(page);
    const slide = f.getByRole("button", { name: "Shot 2" });
    await slide.scrollIntoViewIfNeeded();
    await slide.click();
    const box = f.getByRole("dialog", { name: "Shot 2" });
    await expect(box).toBeVisible();
    await f.getByRole("button", { name: "Next image" }).click();
    await expect(f.getByRole("dialog", { name: "Shot 3" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(f.getByRole("dialog")).toBeHidden();
  });

  test("the review screenshot shows every section in its final state", async ({ page }) => {
    // Sections below the fold are still hidden (opacity 0) until the screenshot code reveals them.
    const shots: string[] = [];
    await page.route("**/api/generate", (route) => {
      try {
        const b = JSON.parse(route.request().postData() ?? "{}");
        shots.push(...(b.messages.at(-1).images ?? []));
      } catch {}
      return route.fulfill({ status: 200, contentType: "text/plain", body: KIT_REPLY });
    });
    await page.waitForTimeout(3000);
    await page.getByRole("button", { name: "Site health report" }).click();
    await page.getByRole("button", { name: "Visual review with AI" }).click();
    await expect.poll(() => shots.length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    expect(shots[0].length).toBeGreaterThan(5000);
    // The screenshots carry the site's own web fonts (embedded as data URLs), not system fonts.
    const child = page.frames().find((f) => f !== page.mainFrame())!;
    const fontCss = await child.evaluate(() => String((window as unknown as { __lvFontCss?: string }).__lvFontCss ?? ""));
    expect(fontCss.length).toBeGreaterThan(50_000);
    expect(fontCss).toMatch(/font-family: 'Playfair Display'/);
  });
});

function siteWith(body: string) {
  return KIT_REPLY.replace(/<section className="flex min-h-screen[\s\S]*?<\/section>/, "").replace(
    '<div style={{ height: 600 }} />',
    body + '<div style={{ height: 600 }} />'
  );
}

test.describe("layout traps", () => {
  const frame = (page: import("@playwright/test").Page) => page.frameLocator('iframe[title="Preview"]');

  test("Stagger inside a plain grid hands its children to that grid (cards sit side by side)", async ({ page }) => {
    const reply = siteWith(
      '<section className="px-8 py-24"><div className="grid grid-cols-3 gap-4"><Stagger><div data-testid="c1" className="h-24 bg-brand-600">A</div><div data-testid="c2" className="h-24 bg-brand-600">B</div><div data-testid="c3" className="h-24 bg-brand-600">C</div></Stagger></div></section>'
    );
    await mockAI(page, { reply });
    await buildSite(page);
    const f = frame(page);
    await f.getByTestId("c1").scrollIntoViewIfNeeded();
    // Measure after the staggered reveal has finished (the kit removes its inline styles when it is done).
    await expect.poll(() => f.getByTestId("c3").evaluate((e) => (e as HTMLElement).style.opacity), { timeout: 15_000 }).toBe("");
    const [a, b, c] = await Promise.all(["c1", "c2", "c3"].map(async (id) => f.getByTestId(id).boundingBox()));
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
    expect(Math.abs(b!.y - c!.y)).toBeLessThan(2);
    expect(b!.x).toBeGreaterThan(a!.x + a!.width - 1);
    expect(c!.x).toBeGreaterThan(b!.x + b!.width - 1);
  });

  test("a Stagger with grid classes keeps each child's col-span (a bento row)", async ({ page }) => {
    const reply = siteWith(
      '<section className="px-8 py-24"><Stagger className="grid grid-cols-4 gap-4"><div data-testid="wide" className="col-span-2 h-24 bg-brand-600">Wide</div><div data-testid="n1" className="h-24 bg-brand-600">1</div><div data-testid="n2" className="h-24 bg-brand-600">2</div></Stagger></section>'
    );
    await mockAI(page, { reply });
    await buildSite(page);
    const f = frame(page);
    await f.getByTestId("wide").scrollIntoViewIfNeeded();
    const wide = await f.getByTestId("wide").boundingBox();
    const n1 = await f.getByTestId("n1").boundingBox();
    expect(wide!.width / n1!.width).toBeGreaterThan(1.8);
    // After the reveal finished, the cards get their own classes back (no stuck inline opacity).
    await expect(f.getByTestId("wide")).toHaveCSS("opacity", "1", { timeout: 10_000 });
    await expect.poll(() => f.getByTestId("wide").evaluate((e) => (e as HTMLElement).style.opacity), { timeout: 10_000 }).toBe("");
  });

  test("the visual review reports a lonely grid and a section that leaves half the screen empty", async ({ page }) => {
    const reply = siteWith(
      '<section className="py-24"><div className="px-8 max-w-[560px]"><h2 className="text-3xl">Simple pricing</h2><p>One</p><p>Two</p><p>Three</p><button type="button">Buy</button></div></section>' +
        '<section className="px-8 py-24"><div className="grid grid-cols-3 gap-4"><Reveal><div>x</div><div>y</div><div>z</div></Reveal></div></section>'
    );
    const requests = await mockAI(page, { reply });
    await buildSite(page);
    await expect(frame(page).getByText("Simple pricing")).toBeAttached();
    await page.waitForTimeout(5000); // the preview reloads once at the end of a build (theme and fonts)
    await page.getByRole("button", { name: "Site health report" }).click();
    await page.getByRole("button", { name: "Visual review with AI" }).click();
    await expect.poll(() => requests.length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    const last = requests[requests.length - 1].messages.at(-1)!;
    expect(last.content).toMatch(/has 3 columns but only ONE child that holds 3 items/);
    expect(last.content).toMatch(/the section "Simple pricing" only uses the left \d+% of the screen/);
  });
});

test.describe("bento rows", () => {
  test("a row with a hole is reported, a full bento and a shorter last row of equal cards are not", async ({ page }) => {
    const card = (cls: string) => `<div className="h-24 bg-brand-600 ${cls}">c</div>`;
    const grid = (name: string, cols: string, cards: string) =>
      `<section className="px-8 py-8"><div className="${name} grid ${cols} gap-4">${cards}</div></section>`;
    const reply = siteWith(
      grid("bento-bad", "grid-cols-6", card("col-span-3") + card("col-span-2") + card("col-span-2") + card("col-span-2") + card("col-span-2")) +
        grid("bento-ok", "grid-cols-6", card("col-span-4") + card("col-span-2") + card("col-span-2") + card("col-span-2") + card("col-span-2")) +
        grid("cards-ok", "grid-cols-3", card("") + card("") + card("") + card("") + card("")) +
        grid("centered-ok", "grid-cols-4 justify-items-center", card("w-24") + card("w-24") + card("w-24") + card("w-24")) +
        grid("raised-ok", "grid-cols-3", card("") + card("-translate-y-4") + card("")) +
        grid("stub-bad", "grid-cols-6", Array.from({ length: 8 }, () => card("")).join("")) +
        // The same hole inside a Stagger (its display: contents wrappers must not hide the cards from the measurement).
        `<section className="px-8 py-8"><Stagger className="staggered-bad grid grid-cols-4 gap-4">${card("col-span-2")}${card("")}</Stagger></section>`
    );
    const requests = await mockAI(page, { reply });
    await buildSite(page);
    await expect(page.frameLocator('iframe[title="Preview"]').locator(".bento-bad")).toBeAttached();
    await page.waitForTimeout(5000); // the preview reloads once at the end of a build
    await page.getByRole("button", { name: "Site health report" }).click();
    await page.getByRole("button", { name: "Visual review with AI" }).click();
    await expect.poll(() => requests.length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    const text = requests[requests.length - 1].messages.at(-1)!.content;
    expect(text).toMatch(/row 1 of the grid class="bento-bad[^"]*" leaves a \d+px hole/);
    expect(text).not.toMatch(/of the grid class="bento-ok/);
    expect(text).not.toMatch(/of the grid class="cards-ok/);
    expect(text).not.toMatch(/of the grid class="centered-ok/);
    expect(text).not.toMatch(/of the grid class="raised-ok/);
    expect(text).toMatch(/row 2 of the grid class="stub-bad[^"]*" leaves a/);
    expect(text).toMatch(/row 1 of the grid class="staggered-bad[^"]*" leaves a/);
  });
});

test.describe("header and hero collisions", () => {
  const PHOTO = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='1600' height='900'><rect width='1600' height='900' fill='teal'/></svg>";
  const frame = (page: import("@playwright/test").Page) => page.frameLocator('iframe[title="Preview"]');
  /** The kit site with a full-screen hero: a Parallax background photo, and (optionally) a fixed navbar sitting on the headline. */
  const heroSite = (collide: boolean) =>
    KIT_REPLY.replace("Reveal, Stagger,", "Reveal, Parallax, Stagger,").replace(
      /<section className="flex min-h-screen[\s\S]*?<\/section>/,
      (collide ? '<header className="fixed inset-x-0 top-[88px] z-50 flex justify-between px-8 text-lg"><a href="#a">HOME AND ABOUT AND PACKAGES</a><a href="#b">ENQUIRE</a></header>' : "") +
        '<section className="relative min-h-screen overflow-hidden px-8 ' + (collide ? "pt-0" : "pt-32") + '">' +
        '<Parallax speed={0.2}><img data-testid="bg" alt="Hero photo" src="' + PHOTO.replace(/"/g, "'") + '" className="absolute inset-0 h-full w-full object-cover opacity-60" /></Parallax>' +
        (collide ? '<p className="absolute left-8 top-8 text-lg">LONDON AND WORLDWIDE PHOTOGRAPHY</p>' : '<p className="relative text-lg">LONDON AND WORLDWIDE PHOTOGRAPHY</p>') +
        '<h1 className="relative text-7xl font-light leading-[0.9]">Amara<br />Voss</h1></section>'
    );

  test("a photo wrapped in Parallax fills the hero instead of collapsing to nothing", async ({ page }) => {
    await mockAI(page, { reply: heroSite(false) });
    await buildSite(page);
    const photo = frame(page).getByTestId("bg");
    await photo.waitFor({ state: "attached", timeout: 60_000 });
    await expect.poll(async () => (await photo.boundingBox())?.height ?? 0, { timeout: 20_000 }).toBeGreaterThan(300);
    expect((await photo.boundingBox())!.width).toBeGreaterThan(400);
  });

  test("a navbar printed over the hero text is measured and one click asks the AI to fix it", async ({ page }) => {
    const requests = await mockAI(page, { reply: heroSite(true) });
    await buildSite(page);
    const banner = page.getByRole("status").filter({ hasText: /layout problems? found/ });
    await expect(banner).toBeVisible({ timeout: 60_000 });
    await banner.getByRole("button", { name: "Fix with AI" }).click();
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    const sent = requests[1].messages.at(-1)!.content;
    expect(sent).toMatch(/is printed on top of the text/);
    expect(sent).toMatch(/LONDON AND WORLDWIDE/);
    expect(sent).toMatch(/the fixed navbar covers the content under it/);
    await expect(page.getByText("Fix the layout problems found on the page")).toBeVisible();
  });

  test("a healthy site (tight headline, closed accordion, carousel, marquee) raises no false alarm", async ({ page }) => {
    await mockAI(page, { reply: heroSite(false) });
    await buildSite(page);
    await frame(page).getByTestId("bg").waitFor({ state: "attached", timeout: 60_000 });
    await page.waitForTimeout(14_000); // past the after-build measurement
    await expect(page.getByText(/layout problems? found/)).toHaveCount(0);
  });
});

test.describe("broken images", () => {
  test("one broken image does not stop the design review, and the AI is told about it", async ({ page }) => {
    const reply = siteWith(
      '<section className="px-8 py-24"><img src="https://invalid.invalid/logo.png" alt="Partner logo" className="h-10 w-40" /><img src="" alt="Empty one" className="h-10 w-40" /></section>'
    );
    const requests = await mockAI(page, { reply, review: true });
    await buildSite(page);
    await expect.poll(() => requests.filter((r) => r.messages.at(-1)?.images?.length).length, { timeout: 120_000 }).toBeGreaterThanOrEqual(1);
    const sent = requests.find((r) => r.messages.at(-1)?.images?.length)!.messages.at(-1)!;
    expect(sent.images).toHaveLength(2);
    expect(sent.images![0].length).toBeGreaterThan(5000);
    expect(sent.content).toMatch(/This image is broken: "Partner logo" \(src https:\/\/invalid\.invalid\/logo\.png\)/);
    expect(sent.content).toMatch(/This image is broken: "Empty one" \(src is empty\)/);
  });
});

test.describe("review keeps your preview size", () => {
  test("the preview size you picked comes back after a design review", async ({ page }) => {
    const requests = await mockAI(page);
    await buildSite(page);
    await settled(page);
    await page.getByRole("button", { name: "Tablet (768px)" }).click();
    await page.getByRole("button", { name: "Site health report" }).click();
    await page.getByRole("button", { name: "Visual review with AI" }).click();
    await expect.poll(() => requests.length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole("button", { name: "Tablet (768px)" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Mobile (390px)" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Desktop" })).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("layout measuring", () => {
  // The canned Hero plus one box pushed 96px past the left edge of the screen.
  const STRAY_REPLY = CANNED_REPLY.replace(
    "<Hero />",
    '<Hero /><div className="absolute -left-24 top-40 h-24 w-24 bg-red-500">STRAY</div>'
  ).replace('className="min-h-screen bg-brand-50"', 'className="relative min-h-screen bg-brand-50"');

  test("the health report flags an element that sticks out past the screen edge", async ({ page }) => {
    await mockAI(page, { reply: STRAY_REPLY });
    await buildSite(page);
    await expect(page.frameLocator('iframe[title="Preview"]').getByText("STRAY")).toBeAttached();
    await settled(page);
    await page.getByRole("button", { name: "Site health report" }).click();
    const row = page.getByText("Nothing sticks out past the screen edge");
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/element\(s\) are cut off, for example <div class="absolute -left-24/)).toBeVisible();
  });

  test("the visual review sends the measured problems along with the screenshots", async ({ page }) => {
    const requests = await mockAI(page, { reply: STRAY_REPLY });
    await buildSite(page);
    await expect(page.frameLocator('iframe[title="Preview"]').getByText("STRAY")).toBeAttached();
    await settled(page);
    await page.getByRole("button", { name: "Site health report" }).click();
    await page.getByRole("button", { name: "Visual review with AI" }).click();
    await expect.poll(() => requests.length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    const last = requests[requests.length - 1].messages.at(-1)!;
    expect(last.images).toHaveLength(2);
    expect(last.content).toMatch(/these layout problems were found/);
    expect(last.content).toMatch(/sticks out past the screen edge: <div class="absolute -left-24/);
  });
});

test.describe("long screenshots", () => {
  test("a tall screenshot is cut into slices and the model is told to read them as one page", async ({ page }) => {
    const requests = await mockAI(page);
    await page.goto("/");
    // A 600 x 3600 "full-page screenshot", made in the browser and handed to the file input.
    await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 600;
      c.height = 3600;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, 600, 3600);
      ctx.fillStyle = "#000";
      ctx.font = "40px sans-serif";
      for (let i = 0; i < 9; i++) ctx.fillText("Section " + (i + 1), 20, 100 + i * 400);
      const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "long.png", { type: "image/png" }));
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(page.locator('img[alt="attachment"]')).toHaveCount(4); // the most images a message can carry
    await page.getByPlaceholder(/landing page for a coffee shop/i).fill("Recreate this page");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/project\//);
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
    const first = requests[0].messages[0];
    expect(first.images).toHaveLength(4);
    expect(first.content).toMatch(/consecutive vertical slices of one long screenshot/);
  });

  test("a normal screenshot stays one image and adds no note", async ({ page }) => {
    const requests = await mockAI(page);
    await page.goto("/");
    await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 1200;
      c.height = 800;
      c.getContext("2d")!.fillRect(0, 0, 1200, 800);
      const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "screen.png", { type: "image/png" }));
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(page.locator('img[alt="attachment"]')).toHaveCount(1);
    await page.getByPlaceholder(/landing page for a coffee shop/i).fill("Recreate this page");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/project\//);
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
    expect(requests[0].messages[0].images).toHaveLength(1);
    expect(requests[0].messages[0].content).not.toMatch(/consecutive vertical slices/);
  });
});

test.describe("building a site (AI mocked)", () => {
  test.beforeEach(async ({ page }) => {
    await mockAI(page);
    await buildSite(page);
  });

  test("the generated site appears in the preview", async ({ page }) => {
    const preview = page.frameLocator('iframe[title="Preview"]');
    await expect(preview.getByRole("heading", { name: "Small-batch coffee, roasted daily." })).toBeVisible();
    await expect(preview.getByText("Harbor Coffee")).toBeVisible();
    // The long list of written files folds into one line.
    await expect(page.getByText("5 files written")).toBeVisible();
  });

  test("a fresh build uses the theme's brand color and fonts, not the default indigo", async ({ page }) => {
    // The canned theme is brand #92400e; Hero's button is bg-brand-600. The page that loads while the AI
    // writes starts with the default theme, so the preview has to reload once at the end of the build.
    const hex = brandScale("#92400e")["600"];
    const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
    const button = page.frameLocator('iframe[title="Preview"]').getByRole("button", { name: "Shop beans" });
    await expect(button).toHaveCSS("background-color", rgb);
    await expect(page.frameLocator('iframe[title="Preview"]').getByRole("heading", { name: /Small-batch/ })).toHaveCSS(
      "font-family",
      /Playfair Display/
    );
  });

  test("design tool popovers open, close with Esc and give focus back", async ({ page }) => {
    await expect(page.frameLocator('iframe[title="Preview"]').getByText("Harbor Coffee")).toBeVisible();
    const health = page.getByRole("button", { name: "Site health report" });
    await health.click();
    await expect(page.getByRole("dialog", { name: "Site health report" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Site health report" })).toBeHidden();
    await expect(health).toBeFocused();
  });

  test("the code tab lists files with line numbers", async ({ page }) => {
    await page.getByRole("tab", { name: "Code" }).click();
    await expect(page.getByRole("navigation", { name: "Project files" }).getByText("/App.js")).toBeVisible();
    await expect(page.getByText(/\d+ lines/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy file contents" })).toBeVisible();
  });

  test("? opens the keyboard shortcuts and Esc closes them", async ({ page }) => {
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Shift+Slash");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeHidden();
  });
});

test.describe("automatic visual review", () => {
  test("after the first build the app screenshots the site and sends it to the AI once", async ({ page }) => {
    const requests = await mockAI(page, { review: true });
    await buildSite(page);
    // The chat shows a short label with the screenshots, not the long prompt.
    await expect(page.getByText("Automatic visual review of the finished site (screenshots attached)")).toBeVisible({ timeout: 80_000 });
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    const last = requests[requests.length - 1].messages.at(-1)!;
    expect(last.images).toHaveLength(2); // desktop and phone
    expect(last.content).toMatch(/visual design review/i);
    // One review only: a short wait does not produce another one.
    await page.waitForTimeout(8000);
    expect(requests.filter((r) => r.messages.at(-1)?.images?.length).length).toBe(1);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("one pane at a time with a bottom tab bar and no sideways scrolling", async ({ page }) => {
    await mockAI(page);
    await buildSite(page);

    const bar = page.getByRole("navigation", { name: "Switch between chat and preview" });
    await expect(bar).toBeVisible();
    // Chat first, and it fits the screen.
    await expect(page.getByLabel("Message the AI")).toBeVisible();
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await fits()).toBe(true);

    await bar.getByRole("button", { name: "Preview" }).click();
    const preview = page.frameLocator('iframe[title="Preview"]');
    await expect(preview.getByRole("heading", { name: "Small-batch coffee, roasted daily." })).toBeVisible();
    const box = await page.locator('iframe[title="Preview"]').boundingBox();
    expect(box!.width).toBeGreaterThan(300);
    expect(await fits()).toBe(true);

    await bar.getByRole("button", { name: "Chat" }).click();
    await expect(page.getByLabel("Message the AI")).toBeVisible();
  });
});

test.describe("published sites on their own subdomain", () => {
  // Needs the Supabase variables (the site is read through get_site) and a root domain of localhost:<port>.
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, "needs Supabase configured in .env.local");
  const port = process.env.E2E_PORT || "3000";
  const SITE = { "src/App.js": "export default function App(){ return <main><h1 data-testid='hello'>Harbor Coffee is live</h1></main>; }" };

  test("<name>.localhost shows the published site, and an unknown name says so", async ({ page }) => {
    await page.route("**/rest/v1/rpc/get_site*", async (route) => {
      const sub = JSON.parse(route.request().postData() ?? "{}").sub;
      const rows = sub === "harbor-coffee" ? [{ project_id: "11111111-1111-1111-1111-111111111111", name: "Harbor Coffee", files: SITE, updated_at: new Date().toISOString() }] : [];
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
    });
    await page.goto(`http://harbor-coffee.localhost:${port}/`);
    await expect(page.frameLocator('iframe[title="Harbor Coffee"]').getByTestId("hello")).toHaveText("Harbor Coffee is live", { timeout: 60_000 });
    await expect(page).toHaveTitle("Harbor Coffee");
    await page.goto(`http://nobody-here.localhost:${port}/`);
    await expect(page.getByRole("heading", { name: "This site isn't published" })).toBeVisible();
    // The bare domain is still the normal app.
    await page.goto(`http://localhost:${port}/`);
    await expect(page.getByPlaceholder(/landing page for a coffee shop/i)).toBeVisible();
  });
});

test.describe("publishing from the Share dialog", () => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, "needs Supabase configured in .env.local");

  test("a signed-in user picks a name, publishes, sees the live address, and can take it offline", async ({ page }) => {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const ref = new URL(sbUrl).hostname.split(".")[0];
    const uid = "22222222-2222-2222-2222-222222222222";
    const session = {
      access_token: "fake", refresh_token: "fake", token_type: "bearer", expires_in: 36000,
      expires_at: Math.floor(Date.now() / 1000) + 36000,
      user: { id: uid, aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    };
    await page.addInitScript(([k, v]) => { try { if (location.protocol.startsWith("http") && !window.name.startsWith("lv-")) localStorage.setItem(k, v); } catch {} }, [`sb-${ref}-auth-token`, JSON.stringify(session)]);

    let row = null as Record<string, unknown> | null;
    const projects = new Map<string, Record<string, unknown>>();
    await page.route("**/rest/v1/**", async (route) => {
      const req = route.request();
      const url = req.url();
      const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (url.includes("/rpc/subdomain_available")) return json(JSON.parse(req.postData() ?? "{}").sub !== "taken-name");
      const one = (req.headers()["accept"] ?? "").includes("pgrst.object");
      const found = (r: unknown) => (one ? (r ? json(r) : json({ code: "PGRST116", details: "0 rows", message: "no rows" }, 406)) : json(r ? [r] : []));
      if (url.includes("/projects")) {
        if (req.method() === "GET") return found(projects.get(new URL(url).searchParams.get("id")?.replace("eq.", "") ?? "") ?? null);
        for (const r of [JSON.parse(req.postData() ?? "{}")].flat()) projects.set(r.id, { ...(projects.get(r.id) ?? {}), ...r });
        return json(null, 201);
      }
      if (url.includes("/shares")) {
        if (req.method() === "GET") return found(row);
        if (req.method() === "POST") { row = { ...(row ?? {}), ...JSON.parse(req.postData() ?? "{}") }; return json(null, 201); }
        if (req.method() === "PATCH") { row = { ...(row ?? {}), ...JSON.parse(req.postData() ?? "{}") }; return json(null, 204); }
        if (req.method() === "DELETE") { row = null; return json(null, 204); }
      }
      return route.continue();
    });
    await mockAI(page);
    await buildSite(page);
    await page.getByRole("button", { name: "Share a read-only link" }).click();
    const dialog = page.getByRole("dialog", { name: "Share a read-only link" });
    const nameField = dialog.getByLabel("Site name");
    await expect(nameField).toHaveValue(/.{3,}/);
    await nameField.fill("taken-name");
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("That name is already taken.");
    await nameField.fill("Harbor Coffee!");
    await expect(nameField).toHaveValue("harborcoffee");
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog.getByRole("link", { name: /harborcoffee\.localhost:\d+ is live/ })).toBeVisible();
    expect(row?.subdomain).toBe("harborcoffee");
    await dialog.getByRole("button", { name: "Take offline" }).click();
    await expect(dialog.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
    expect(row?.subdomain).toBeNull();
  });
});

test.describe("sign-in dialog", () => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, "needs Supabase configured in .env.local");

  test("sits on top of the home page instead of under the headline", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await expect(dialog).toBeVisible();
    // The element at the middle of the dialog must be the dialog itself (or part of it), not the headline behind it.
    const covered = await dialog.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + 20);
      return !top || !el.contains(top);
    });
    expect(covered).toBe(false);
  });
});

test.describe("light / dark / black-and-white switch", () => {
  const frame = (page: import("@playwright/test").Page) => page.frameLocator('iframe[title="Preview"]');

  test("every built site has the switch; Dark and Black & white apply a filter, Light removes it", async ({ page }) => {
    await mockAI(page);
    await buildSite(page);
    const f = frame(page);
    const html = f.locator("html");
    await f.getByRole("button", { name: /Theme: light, dark or black and white/ }).click({ timeout: 60_000 });
    await f.getByRole("radio", { name: "Dark" }).click();
    await expect(html).toHaveAttribute("data-lv-theme", "flip");
    const filter = (sel: string) => f.locator(sel).evaluate((el) => getComputedStyle(el).filter);
    expect(await filter("html")).toMatch(/invert\(1\)/);
    await f.getByRole("button", { name: /Theme: light, dark or black and white/ }).click();
    await f.getByRole("radio", { name: "Black & white" }).click();
    await expect(html).toHaveAttribute("data-lv-theme", "bw");
    expect(await filter("html")).toMatch(/grayscale\(1\)/);
    await f.getByRole("button", { name: /Theme: light, dark or black and white/ }).click();
    await f.getByRole("radio", { name: "Light" }).click();
    await expect(html).not.toHaveAttribute("data-lv-theme", /.+/);
  });

  test("the Site panel can turn the switch off for a site", async ({ page }) => {
    await mockAI(page);
    await buildSite(page);
    const f = frame(page);
    await expect(f.getByRole("button", { name: /Theme: light, dark or black and white/ })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /Site settings/ }).click();
    await page.getByLabel(/Light \/ dark \/ black & white switch/).uncheck();
    await expect(f.getByRole("button", { name: /Theme: light, dark or black and white/ })).toHaveCount(0, { timeout: 30_000 });
  });
});
