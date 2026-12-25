import { enterDemo, expect, expectNoOverflow, test } from "./fixtures";

test("greeting: a drawing, one line that a tap changes, and the campus temperature only when known", async ({ page, errors }) => {
  void errors;
  const weather: string[] = [];
  page.on("request", (r) => { if (r.url().includes("open-meteo")) weather.push(r.url()); });
  await page.setViewportSize({ width: 360, height: 780 });
  // Midday: after midnight the sleepy pair stands here instead of the drawing.
  await page.clock.setFixedTime(new Date(new Date().setHours(12, 0, 0, 0)));
  await enterDemo(page);
  await expect(page.locator("h1 [data-emblem]")).toBeVisible();
  const line = page.locator("[data-greet]");
  await expect(line).not.toBeEmpty();
  const first = await line.innerText();
  await line.click();
  await expect(line).not.toHaveText(first);
  await expect(page.locator("[data-campus-temp]")).toHaveCount(0);
  await page.evaluate(() => sessionStorage.setItem("havruta.weather", JSON.stringify({ city: "haifa", at: Date.now(), temp: 17, mood: "rain" })));
  await page.reload();
  await expect(page.locator("[data-campus-temp]")).toContainText("17°");
  await expect(page.locator('h1 [data-emblem="rain"]')).toBeVisible();
  await expectNoOverflow(page);
  expect(weather, "the demo asks no weather service").toEqual([]);
});
