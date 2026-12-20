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