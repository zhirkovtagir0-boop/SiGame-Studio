// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { importSiq, updateQuestion, updatePackageName, exportSiq } from "../src/siq";

const sample = `<?xml version="1.0" encoding="utf-8"?>
<package name="Мой первый пак" version="5" publisher="foma" language="ru" generator="SiGame Studio">
 <rounds><round name="Первый раунд"><themes><theme name="кто молодец??"><questions>
 <question price="100"><params><param name="question" type="content"><item type="text">кто молодец?</item></param></params><right><answer>chat gpt!!!</answer></right><wrong/></question>
 </questions></theme></themes></round></rounds>
</package>`;

describe("SIQ import/export", () => {
  it("reads the package root from the real sample format and nested question fields", async () => {
    const zip = new JSZip(); zip.file("content.xml", sample);
    const file = new File([await zip.generateAsync({type:"blob"})], "sample.siq");
    const pkg = await importSiq(file);
    expect(pkg.name).toBe("Мой первый пак");
    expect(pkg.rounds[0].name).toBe("Первый раунд");
    expect(pkg.rounds[0].themes[0].name).toBe("кто молодец??");
    expect(pkg.rounds[0].themes[0].questions[0].text).toBe("кто молодец?");
    expect(pkg.rounds[0].themes[0].questions[0].answer).toBe("chat gpt!!!");
  });
  it("updates fields while retaining unknown XML nodes and archive assets", async () => {
    const zip = new JSZip(); zip.file("nested/content.xml", sample); zip.file("Images/pic.png", "fake-image");
    const file = new File([await zip.generateAsync({type:"blob"})], "sample.siq");
    const pkg = await importSiq(file);
    updatePackageName(pkg, "Тестовый пак");
    updateQuestion(pkg.rounds[0].themes[0].questions[0], {text:"Новый вопрос",answer:"Новый ответ"});
    const output = await exportSiq(pkg);
    const result = await JSZip.loadAsync(output);
    const xml = await result.file("nested/content.xml")!.async("text");
    expect(xml).toContain('name="Тестовый пак"');
    expect(xml).toContain("Новый вопрос");
    expect(xml).toContain("Новый ответ");
    expect(xml).toContain("<wrong/>");
    expect(result.file("Images/pic.png")).not.toBeNull();
  });
});
describe("SIQ 0.4 editing", () => {
  async function load(xml: string, assets: Record<string, string> = {}, path = "content.xml") {
    const zip = new JSZip();
    zip.file(path, xml);
    for (const [name, value] of Object.entries(assets)) zip.file(name, value);
    return importSiq(new File([await zip.generateAsync({type:"blob"})], "test.siq"));
  }

  it("creates a native v5 package, including newly added structure and answers", async () => {
    const { createPackage, addQuestion, addAnswer, updateAnswer, questionAnswers, updateType } = await import("../src/siq");
    const pkg = createPackage();
    const question = pkg.rounds[0].themes[0].questions[0];
    updateQuestion(question, {text:"Вопрос & подсказка", answer:"Ответ", price:"200"});
    addAnswer(question);
    updateAnswer(question, questionAnswers(question)[1], "Другой ответ; вариант");
    updateType(question, "stake");
    addQuestion(pkg, 0, 0);
    const roundTrip = await importSiq(new File([await exportSiq(pkg)], "new.siq"));
    const qs = roundTrip.rounds[0].themes[0].questions;
    expect(roundTrip.version).toBe("5");
    expect(qs).toHaveLength(2);
    expect(qs[0].text).toBe("Вопрос & подсказка");
    expect(qs[0].element.getAttribute("type")).toBe("stake");
    expect(questionAnswers(qs[0]).map(a=>a.textContent)).toEqual(["Ответ", "Другой ответ; вариант"]);
    expect(qs[1].price).toBe("300");
    expect(qs[1].element.namespaceURI).toBe(pkg.root.namespaceURI);
    expect(qs[1].element.querySelector("item")?.namespaceURI).toBe(pkg.root.namespaceURI);
  });

  it("handles prefixed XML and retains non-text fragments, attributes and alternate answers", async () => {
    const { questionContent, questionAnswers, addText, updateContent, addRound } = await import("../src/siq");
    const xml = '<s:package xmlns:s="urn:siq" name="Test" version="5"><s:rounds><s:round name="R"><s:themes><s:theme name="T"><s:questions><s:question price="100" type="secret"><s:params><s:param name="question" type="content"><s:item type="image" isRef="True" duration="00:00:10">pic.png</s:item><s:item type="text">first</s:item><s:item type="text">second</s:item></s:param><s:param name="secret" type="simple">keep</s:param></s:params><s:right><s:answer>one; two</s:answer><s:answer>alternate</s:answer></s:right><s:wrong><s:answer>no</s:answer></s:wrong></s:question></s:questions></s:theme></s:themes></s:round></s:rounds></s:package>';
    const pkg = await load(xml, {"Images/pic.png": "image"});
    const q = pkg.rounds[0].themes[0].questions[0];
    updateQuestion(q, {text:"edited", answer:"changed"});
    addText(q);
    updateContent(q, questionContent(q)[3], "third");
    addRound(pkg);
    const out = await importSiq(new File([await exportSiq(pkg)], "test.siq"));
    const edited = out.rounds[0].themes[0].questions[0];
    expect(questionContent(edited).map(c=>c.value)).toEqual(["pic.png","edited","second","third"]);
    expect(questionContent(edited)[0].element.getAttribute("duration")).toBe("00:00:10");
    expect(questionAnswers(edited).map(a=>a.textContent)).toEqual(["changed","alternate"]);
    expect(edited.element.getAttribute("type")).toBe("secret");
    expect(edited.element.getElementsByTagNameNS("urn:siq","param")[1].textContent).toBe("keep");
    expect(edited.element.getElementsByTagNameNS("urn:siq","wrong")[0].textContent).toBe("no");
    expect(out.rounds[1].element.namespaceURI).toBe("urn:siq");
    expect(out.rounds[1].element.prefix).toBe("s");
  });

  it("respects legacy scenarios and does not change content after the answer marker", async () => {
    const { questionContent, addQuestion, addText, updateContent } = await import("../src/siq");
    const xml = '<package name="Old" version="4"><rounds><round name="R"><themes><theme name="T"><questions><question price="100"><type name="cat"><param name="cost">100</param></type><scenario><atom type="image">@pic.png</atom><atom>old text</atom><atom type="marker"/><atom>answer reveal</atom></scenario><right><answer>yes</answer></right></question></questions></theme></themes></round></rounds></package>';
    const pkg = await load(xml, {"Images/pic.png":"image"});
    const q = pkg.rounds[0].themes[0].questions[0];
    expect(questionContent(q).map(c=>c.value)).toEqual(["pic.png","old text"]);
    updateQuestion(q, {text:"new text"});
    addText(q);
    updateContent(q, questionContent(q)[2], "extra");
    addQuestion(pkg, 0, 0);
    const scenario = q.element.querySelector("scenario")!;
    expect(Array.from(scenario.children).map(c=>c.textContent)).toEqual(["@pic.png", "new text", "extra", "", "answer reveal"]);
    expect(q.element.querySelector("type param")?.textContent).toBe("100");
    expect(pkg.rounds[0].themes[0].questions[1].element.querySelector("scenario atom")).not.toBeNull();
    expect(pkg.rounds[0].themes[0].questions[1].element.querySelector("params")).toBeNull();
  });

  it("adds media with unique native archive paths and never drops existing attachments", async () => {
    const { addMedia, questionContent, archiveMediaPath, removeContent } = await import("../src/siq");
    const pkg = await load(sample, {"nested/Images/pic.png":"original", "nested/extra.bin":"keep"}, "nested/content.xml");
    const q = pkg.rounds[0].themes[0].questions[0];
    await addMedia(pkg, q, new File(["new image"], "pic.png", {type:"image/png"}), "image");
    await addMedia(pkg, q, new File(["another image"], "pic.png", {type:"image/png"}), "image");
    await addMedia(pkg, q, new File(["audio"], "звук.mp3", {type:"audio/mpeg"}), "audio");
    const entries = questionContent(q);
    expect(entries.slice(1).map(c=>c.value)).toEqual(["pic-2.png","pic-3.png","звук.mp3"]);
    expect(entries.slice(1).every(c=>c.reference)).toBe(true);
    expect(archiveMediaPath(pkg, entries[1])).toBe("nested/Images/pic-2.png");
    expect(archiveMediaPath(pkg, entries[3])).toBe("nested/Audio/звук.mp3");
    removeContent(q, entries[2]); // keep the asset because another question may refer to it.
    const zip = await JSZip.loadAsync(await exportSiq(pkg));
    expect(await zip.file("nested/Images/pic.png")!.async("text")).toBe("original");
    expect(await zip.file("nested/Images/pic-2.png")!.async("text")).toBe("new image");
    expect(await zip.file("nested/Images/pic-3.png")!.async("text")).toBe("another image");
    expect(await zip.file("nested/extra.bin")!.async("text")).toBe("keep");
    expect(await zip.file("nested/Audio/звук.mp3")!.async("text")).toBe("audio");
    const roundTrip = await importSiq(new File([await exportSiq(pkg)], "media.siq"));
    expect(questionContent(roundTrip.rounds[0].themes[0].questions[0]).map(c=>c.value)).toEqual(["кто молодец?","pic-2.png","звук.mp3"]);
  });

  it("does not mutate the question or its archive when an attachment is invalid", async () => {
    const { addMedia, questionContent } = await import("../src/siq");
    const pkg = await load(sample); const q = pkg.rounds[0].themes[0].questions[0];
    await expect(addMedia(pkg, q, new File(["invalid"], "bad.exe"), "image")).rejects.toThrow("Формат файла");
    expect(questionContent(q)).toHaveLength(1);
    expect(Object.keys(pkg.archive.files)).toEqual(["content.xml"]);
  });

  it("prefers exact content.xml over similarly named files and refuses ambiguous nested packages", async () => {
    const pkg = await load(sample, {"notcontent.xml":"bad", "nested/content.xml":"bad"});
    expect(pkg.contentPath).toBe("content.xml");
    await expect(load(sample, {"other/content.xml":sample}, "nested/content.xml")).rejects.toThrow("несколько");
  });

  it("rejects malformed or unrelated XML", async () => {
    await expect(load("<package><unclosed>")).rejects.toThrow("некорректный XML");
    await expect(load("<unrelated/>")).rejects.toThrow("Неизвестный корневой элемент");
  });
});

it("still opens structures created by earlier Studio versions with empty namespaces", async () => {
  const zip = new JSZip();
  zip.file("content.xml", '<package xmlns="urn:siq" name="Test" version="5"><rounds><round xmlns="" name="Earlier Studio"><themes><theme name="T"><questions><question price="100"><params><param name="question" type="content"><item type="text">hello</item></param></params><right><answer>world</answer></right></question></questions></theme></themes></round></rounds></package>');
  const pkg = await importSiq(new File([await zip.generateAsync({type:"blob"})], "old-studio.siq"));
  expect(pkg.rounds[0].themes[0].questions[0].text).toBe("hello");
});

it("validates text encoding and handles the standard UTF-16 BOM", async () => {
  const xml = '<package name="Тест" version="5"><rounds/></package>';
  const bytes = new Uint8Array(2 + xml.length*2);
  bytes.set([255,254]); const view = new DataView(bytes.buffer);
  for (let i=0;i<xml.length;i++) view.setUint16(2+i*2,xml.charCodeAt(i),true);
  const zip = new JSZip();
  zip.file("content.xml", bytes);
  const pkg = await importSiq(await zip.generateAsync({type:"blob"}));
  expect(pkg.name).toBe("Тест");
  const exported = await JSZip.loadAsync(await exportSiq(pkg));
  expect(await exported.file("content.xml")!.async("string")).toContain('encoding="utf-8"');
});

it("leaves the live archive unchanged after exporting a package", async () => {
  const {createPackage} = await import("../src/siq");
  const pkg = createPackage();
  expect(pkg.archive.file("content.xml")).toBeNull();
  const output = await exportSiq(pkg);
  expect(pkg.archive.file("content.xml")).toBeNull();
  expect((await JSZip.loadAsync(output)).file("content.xml")).not.toBeNull();
});

it("rejects archives above the configured file limit before reading them", async () => {
  const {limits} = await import("../src/siq");
  const stub = new Blob();
  Object.defineProperty(stub, "size", {value:limits.archive+1});
  await expect(importSiq(stub)).rejects.toThrow("128 МБ");
});

it("rejects unsupported XML document types", async () => {
  const zip = new JSZip();
  zip.file("content.xml", '<!DOCTYPE package><package version="5"/>');
  await expect(importSiq(await zip.generateAsync({type:"blob"}))).rejects.toThrow("DOCTYPE");
});

it("repeatedly imports and exports without duplicating the XML declaration", async () => {
  const zip = new JSZip();
  zip.file("content.xml", sample);
  let pkg = await importSiq(await zip.generateAsync({type:"blob"}));
  for (let i=0;i<3;i++) {
    const blob = await exportSiq(pkg);
    const xml = await (await JSZip.loadAsync(blob)).file("content.xml")!.async("string");
    expect(xml.match(/<\?xml\s/g)).toHaveLength(1);
    pkg = await importSiq(blob);
  }
  expect(pkg.name).toBe("Мой первый пак");
});
