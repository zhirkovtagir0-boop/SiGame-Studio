// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import JSZip from "jszip";

it("creates, edits, attaches, exports and reopens a package through the editor entry point", async () => {
  document.body.innerHTML = '<div id="app"></div>';
  const downloaded: Blob[] = [];
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob: Blob) { downloaded.push(blob); return "blob:test"; }
    static revokeObjectURL() {}
  });
  const clickDownload = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await import("../src/main");
  function click(selector: string) { document.querySelector<HTMLButtonElement>(selector)!.click(); }
  function fill(selector: string, value: string) {
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function selectFile(selector: string, file: File) {
    const input = document.querySelector<HTMLInputElement>(selector)!;
    Object.defineProperty(input, "files", { configurable:true, value:[file] });
    input.dispatchEvent(new Event("change", { bubbles:true }));
  }
  click("#new");
  fill("#packname", "Тест <&>");
  fill("[data-text]", "Вопрос");
  fill("[data-answer]", "Ответ");
  click("[data-add-answer]");
  fill('[data-answer][data-index="1"]', "Другой ответ; вариант");
  const type = document.querySelector<HTMLSelectElement>("[data-qtype]")!;
  type.value = "stake";
  type.dispatchEvent(new Event("change", {bubbles:true}));
  selectFile('[data-media][data-type="image"]', new File(["image bytes"], "pic.png", {type:"image/png"}));
  await vi.waitFor(() => expect(document.querySelector(".status")!.textContent).toBe("Добавлено: pic.png"));
  click("[data-add-question]");
  expect(document.querySelectorAll("[data-qtype]")).toHaveLength(2);
  fill('[data-text="0:0:1"]', "Второй вопрос");
  fill('[data-answer="0:0:1"]', "Ответ 2");
  fill('[data-price="0:0:1"]', "-2");
  click("#save");
  expect(downloaded).toHaveLength(0);
  expect(document.querySelector(".status")!.textContent).toContain("целым числом");
  fill('[data-price="0:0:1"]', "200");
  click("#save");
  await vi.waitFor(() => expect(downloaded).toHaveLength(1));
  expect(clickDownload).toHaveBeenCalledOnce();
  const archive = await JSZip.loadAsync(downloaded[0]);
  expect(await archive.file("Images/pic.png")!.async("text")).toBe("image bytes");
  const xml = new DOMParser().parseFromString(await archive.file("content.xml")!.async("text"),"application/xml");
  expect(xml.documentElement.getAttribute("name")).toBe("Тест <&>");
  expect(xml.querySelectorAll("questions > question")).toHaveLength(2);
  expect(xml.querySelector("question")?.getAttribute("type")).toBe("stake");
  expect(Array.from(xml.querySelectorAll("right > answer")).map(a=>a.textContent)).toEqual(["Ответ","Другой ответ; вариант","Ответ 2"]);
  selectFile("#file", new File([downloaded[0]], "roundtrip.siq"));
  await vi.waitFor(() => expect(document.querySelector(".status")!.textContent).toBe("Загружен: roundtrip.siq"));
  expect(document.querySelector<HTMLInputElement>('[data-answer][data-index="1"]')!.value).toBe("Другой ответ; вариант");
  fill("[data-text]", "Несохранённое изменение");
  selectFile("#file",new File(["broken"],"broken.siq"));
  await vi.waitFor(() => expect(document.querySelector(".status")!.textContent).toContain("Не удалось открыть:"));
  expect(document.querySelector<HTMLTextAreaElement>("[data-text]")!.value).toBe("Несохранённое изменение");
  expect(document.querySelector("#dirty")!.textContent).toBe("● Не сохранено");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
