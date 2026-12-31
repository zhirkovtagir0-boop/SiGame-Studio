import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import JSZip from "jszip";

const newFixture = "test-results/fixtures/studio-new.siq";
const upstreamFixture = "test-results/fixtures/upstream-test.siq";
const editedFixture = "test-results/fixtures/upstream-edited.siq";
const upstreamUrl = "https://raw.githubusercontent.com/VladimirKhil/SI/132ad16f369d3b6ae95c0001d21df1e33012d7ed/test/Common/SIPackages.Tests/test.siq";
const upstreamHash = "51b369c2b8923e8af2a3fa34eaf4fb846af0dc65b9d6b6c5245525c3b047a094";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/V0AAAAASUVORK5CYII=", "base64");

test.beforeAll(async () => { await mkdir("test-results/fixtures", { recursive:true }); });

async function readUpstream() {
  let data = await readFile(upstreamFixture).catch(()=>undefined);
  if (!data) {
    const response = await fetch(upstreamUrl);
    if (!response.ok) throw new Error("Unable to load the pinned upstream SIQ fixture: " + response.status);
    data = Buffer.from(await response.arrayBuffer());
    await writeFile(upstreamFixture, data);
  }
  expect(createHash("sha256").update(data).digest("hex")).toBe(upstreamHash);
  return data;
}

test("builds, validates, exports and reimports a playable SIQ v5 in Chromium", async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on("pageerror", error => pageErrors.push(error));
  await page.goto("/");
  await page.getByRole("button", {name:"Создать пакет"}).click();
  await page.getByLabel("Название",{exact:true}).fill("Тест <&>");
  await page.getByLabel("Издатель").fill("Studio");
  await page.getByLabel("Текст вопроса",{exact:true}).fill("\nЧто на картинке?");
  await page.getByLabel("Правильный ответ 1",{exact:true}).fill("Пиксель");
  await page.getByRole("button",{name:"＋ Вариант ответа"}).click();
  await page.getByLabel("Правильный ответ 2",{exact:true}).fill("Точка; вариант");
  await page.getByLabel("Тип вопроса",{exact:true}).selectOption("stake");
  await page.locator('[data-media][data-type="image"]').setInputFiles({name:"пиксель.png",mimeType:"image/png",buffer:png});
  await expect(page.getByRole("status")).toHaveText("Добавлено: пиксель.png");
  await page.getByRole("button",{name:"Просмотр",exact:true}).click();
  await expect(page.locator("img.media-preview")).toBeVisible();
  await page.getByRole("button",{name:"＋ Добавить раунд",exact:true}).click();
  await page.getByLabel("Тип раунда",{exact:true}).last().selectOption("final");
  await page.getByRole("button",{name:"＋ Добавить тему",exact:true}).last().click();
  await page.getByRole("button",{name:"＋ Добавить вопрос",exact:true}).last().click();
  await page.getByLabel("Текст вопроса",{exact:true}).last().fill("Финал");
  await page.getByLabel("Правильный ответ 1",{exact:true}).last().fill("Итог");
  await page.getByRole("button",{name:"Проверить",exact:true}).click();
  await expect(page.getByRole("region",{name:"Проверка пакета"})).toContainText("Замечаний нет");
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  await (await download).saveAs(newFixture);
  const bytes = await readFile(newFixture);
  const zip = await JSZip.loadAsync(bytes);
  expect(await zip.file("Images/пиксель.png")!.async("nodebuffer")).toEqual(png);
  await page.getByLabel("Открыть",{exact:true}).setInputFiles({name:"roundtrip.siq",mimeType:"application/zip",buffer:bytes});
  await expect(page.getByRole("status")).toHaveText("Загружен: roundtrip.siq");
  await expect(page.getByLabel("Текст вопроса",{exact:true}).first()).toHaveValue("\nЧто на картинке?");
  await expect(page.getByLabel("Правильный ответ 2",{exact:true})).toHaveValue("Точка; вариант");
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test("restores local drafts and undoes media and edits without losing them", async ({ page }) => {
  page.on("dialog", dialog => { void dialog.accept(); });
  await page.goto("/");
  await page.getByRole("button",{name:"Создать пакет"}).click();
  const question = page.getByLabel("Текст вопроса",{exact:true});
  await question.fill("Начало");
  await page.getByLabel("Правильный ответ 1",{exact:true}).fill("Первый\nВторой");
  await page.locator('[data-media][data-type="image"]').setInputFiles({name:"pixel.png",mimeType:"image/png",buffer:png});
  await expect(page.getByRole("status")).toHaveText("Добавлено: pixel.png");
  await page.getByRole("button",{name:"Отменить",exact:true}).click();
  await expect(page.getByText("pixel.png",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Вернуть",exact:true}).click();
  await expect(page.getByText("pixel.png",{exact:true})).toBeVisible();
  await question.fill("Изменение");
  await page.getByRole("button",{name:"Отменить",exact:true}).click();
  await expect(question).toHaveValue("Начало");
  await page.getByRole("button",{name:"Вернуть",exact:true}).click();
  await expect(question).toHaveValue("Изменение");
  await expect(page.locator("#recovery-status")).toHaveText("Черновик сохранён в этом браузере");
  await page.reload();
  await page.getByRole("button",{name:"Восстановить",exact:true}).click();
  await expect(question).toHaveValue("Изменение");
  await expect(page.getByLabel("Правильный ответ 1",{exact:true})).toHaveValue("Первый\nВторой");
  await expect(page.getByText("pixel.png",{exact:true})).toBeVisible();
  await page.getByLabel("Открыть",{exact:true}).setInputFiles({name:"broken.siq",mimeType:"application/zip",buffer:Buffer.from("not a ZIP")});
  await expect(page.getByRole("status")).toContainText("Не удалось открыть");
  await expect(question).toHaveValue("Изменение");
});

test("round-trips an official SIGame test package without touching non-XML entries", async ({ page }) => {
  const original = await readUpstream();
  await page.goto("/");
  await page.getByLabel("Открыть .siq",{exact:true}).setInputFiles({name:"test.siq",mimeType:"application/zip",buffer:original});
  await expect(page.getByRole("status")).toHaveText("Загружен: test.siq");
  await page.getByLabel("Название",{exact:true}).fill("Edited upstream");
  await page.getByLabel("Правильный ответ 1",{exact:true}).first().fill("Edited answer");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button",{name:"Скачать .siq",exact:true}).click();
  await (await downloading).saveAs(editedFixture);
  const before = await JSZip.loadAsync(original);
  const after = await JSZip.loadAsync(await readFile(editedFixture));
  const assets = Object.keys(before.files).filter(path => !before.files[path].dir && path !== "content.xml");
  expect(assets.length).toBeGreaterThan(0);
  for (const path of assets) expect(await after.file(path)!.async("nodebuffer")).toEqual(await before.file(path)!.async("nodebuffer"));
  expect(await after.file("content.xml")!.async("string")).toContain("Edited answer");
});
