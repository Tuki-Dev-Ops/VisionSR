/**
 * End-to-end smoke test: the real UI against the real backend.
 *
 * It checks what a type checker cannot: that the drive plays, the wheel answers the
 * keyboard, every switch flips and nothing throws on the way.
 *
 *   APP_URL=http://127.0.0.1:3100 node e2e-smoke.mjs
 */
import { launchBrowser } from "./e2e-browser.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = path.join(ROOT, "outputs", "e2e");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3000";
const LOAD_MS = 60_000;

fs.mkdirSync(SHOTS, { recursive: true });

const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) failures.push(name);
};

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

// Any uncaught client-side error is a failure, even if the UI still looks fine.
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});

/** Whether `read` returns something else than `before` within the time. */
const changes = async (read, before, timeout = 20_000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if ((await read()) !== before) return true;
    await page.waitForTimeout(100);
  }
  return false;
};

try {
  await page.goto(APP, { timeout: LOAD_MS });
  const speed = page.getByTestId("speed");
  await speed.waitFor({ timeout: LOAD_MS });
  await shot("1-loaded");
  check("app loads", true);

  const connected = page.getByRole("button", { name: "Backend connected" });
  await connected.waitFor({ timeout: 10_000 }).catch(() => {});
  check("backend reachable from the browser", await connected.isVisible());

  const readSpeed = () => speed.textContent();
  check("speed changes while the drive plays", await changes(readSpeed, await readSpeed()));

  const overflow = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  check("the page fits the screen", overflow <= 0, `${overflow} px over`);

  const switches = page.getByRole("switch");
  const count = await switches.count();
  check("the console has switches", count > 0, `${count}`);
  for (let i = 0; i < count; i++) {
    const item = switches.nth(i);
    const before = await item.getAttribute("aria-checked");
    await item.click();
    const flipped = await changes(() => item.getAttribute("aria-checked"), before, 5_000);
    check(`switch "${await item.innerText()}" toggles`, flipped);
    await item.click();
  }

  const wheel = page.getByRole("slider", { name: "Steering wheel" });
  const readWheel = async () => Number(await wheel.getAttribute("aria-valuenow"));
  // A switch has focus from the loop above, and switches leave the arrow keys alone.
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(500);
  const left = await readWheel();
  await page.keyboard.up("ArrowLeft");
  check("the left arrow steers left", left < 0, `${left}`);
  const centred = await page
    .waitForFunction((el) => el.getAttribute("aria-valuenow") === "0", await wheel.elementHandle(), { timeout: 5_000 })
    .then(() => true, () => false);
  check("the wheel returns to centre", centred);

  const position = page.getByRole("slider", { name: "Position in the drive" });
  await position.focus();
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(300);
  check("arrows on the playback slider do not steer", (await readWheel()) === 0);
  await page.keyboard.up("ArrowRight");

  await page.getByRole("button", { name: "Take over" }).click();
  await page.keyboard.down("w");
  const go = page.getByRole("button", { name: "Go", exact: true });
  check("W presses the pedal in manual mode", (await go.getAttribute("aria-pressed")) === "true");
  await page.keyboard.up("w");
  await shot("2-manual");
  await page.getByRole("button", { name: "Back to replay" }).click();

  for (const group of ["View", "Weather", "Drive"]) {
    const options = page.getByRole("radiogroup", { name: group, exact: true }).getByRole("radio");
    for (let i = 0; i < (await options.count()); i++) {
      const option = options.nth(i);
      await option.click();
      if (group === "Drive") await speed.waitFor({ timeout: LOAD_MS });
      check(`${group} "${await option.innerText()}"`, (await option.getAttribute("aria-checked")) === "true");
      if (group !== "Weather") {
        await page.waitForTimeout(1500);
        await shot(`3-${group}-${i}`.toLowerCase());
      }
    }
  }

  await page.getByRole("button", { name: "Services" }).click();
  check("the services list opens", await page.getByRole("dialog", { name: "Services" }).isVisible());

  check("no uncaught client errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("smoke run", false, error.message);
  await shot("error").catch(() => {});
} finally {
  await browser.close();
}

console.log(`\nscreenshots: ${SHOTS}`);
if (failures.length) {
  console.log(`\n${failures.length} check(s) failed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\nall checks passed");
