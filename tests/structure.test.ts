// @vitest-environment jsdom
import { it, expect } from "vitest";
import JSZip from "jszip";
import { parseDocument, serializePackage, moveRound, moveTheme, moveQuestion, moveContent, duplicateRound, duplicateTheme, duplicateQuestion, questionContent, updateContent } from "../src/siq";
import { snapshot, restore, EditHistory } from "../src/history";

const xml = '<package version="5" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd" xmlns:x="urn:custom"><rounds><round name="R1"><themes><theme name="T1"><questions><question price="100" type="secret" x:custom="keep"><params><param name="question" type="content"><item type="text">first</item><!--keep--><x:extra/><item type="image" isRef="True">p.png</item></param><param name="custom" type="x"><x:unknown>keep</x:unknown></param></params><right><answer>A</answer></right></question><!--gap--><x:unknown/><question price="200"><right><answer>B</answer></right></question></questions></theme><x:keep/><theme name="T2"><questions/></theme></themes></round><!--round-gap--><round name="R2"><themes/></round></rounds></package>';
const names = (nodes: HTMLCollection) => Array.from(nodes, n=>n.localName);
it("swaps known sibling slots without moving unknown nodes or changing names, prices, types or XML namespaces", () => {
  const pkg = parseDocument(xml,new JSZip(),"content.xml");
  expect(moveRound(pkg,0,-1)).toBe(false);
  expect(moveRound(pkg,0,1)).toBe(true);
  expect(pkg.rounds.map(r=>r.name)).toEqual(["R2","R1"]);
  const r = pkg.rounds[1];
  expect(moveTheme(r,0,1)).toBe(true);
  expect(names(r.themes[1].element.parentElement!.children)).toEqual(["theme","keep","theme"]);
  const t = r.themes[1];
  expect(moveQuestion(t,0,1)).toBe(true);
  expect(names(t.questions[0].element.parentElement!.children)).toEqual(["question","unknown","question"]);
  const q = t.questions[1];
  expect(q.price).toBe("100");
  expect(moveContent(q,0,1)).toBe(true);
  expect(questionContent(q).map(c=>c.value)).toEqual(["p.png","first"]);
  expect(names(questionContent(q)[0].element.parentElement!.children)).toEqual(["item","extra","item"]);
  expect(serializePackage(pkg)).toContain('<!--keep-->');
  expect(serializePackage(pkg)).toContain('x:custom="keep"');
  expect(serializePackage(pkg)).toContain('<x:unknown>keep</x:unknown>');
});
it("deep copies XML independently, reuses media, and round-trips undo/redo", async () => {
  const zip = new JSZip();
  zip.file("Images/p.png","image");
  const pkg = parseDocument(xml,zip,"content.xml");
  const history = new EditHistory();
  history.record(snapshot(pkg));
  expect(duplicateQuestion(pkg.rounds[0].themes[0],0)).toBe(true);
  const t = pkg.rounds[0].themes[0];
  const [old,copy] = t.questions;
  expect(old.element.isEqualNode(copy.element)).toBe(true);
  updateContent(copy,questionContent(copy)[0],"copy only");
  expect(questionContent(old)[0].value).toBe("first");
  expect(duplicateTheme(pkg.rounds[0],0)).toBe(true);
  expect(duplicateRound(pkg,0)).toBe(true);
  expect(pkg.rounds[0].element.isEqualNode(pkg.rounds[1].element)).toBe(true);
  expect(pkg.archive).toBe(zip);
  expect(Object.keys(zip.files).filter(n=>!zip.files[n].dir)).toEqual(["Images/p.png"]);
  expect(await zip.file("Images/p.png")!.async("text")).toBe("image");
  const undone = restore(history.undo(snapshot(pkg))!);
  expect(undone.rounds).toHaveLength(2);
  expect(undone.rounds[0].themes[0].questions).toHaveLength(2);
  const redone = restore(history.redo(snapshot(undone))!);
  expect(serializePackage(redone)).toBe(serializePackage(pkg));
});
it("cannot move legacy question atoms across the answer marker", () => {
  const pkg = parseDocument('<package version="4"><rounds><round><themes><theme><questions><question price="100"><scenario><atom>first</atom><atom type="voice">@p.mp3</atom><atom type="marker"/><atom>answer</atom></scenario><right><answer>A</answer></right></question></questions></theme></themes></round></rounds></package>',new JSZip(),"content.xml");
  const q = pkg.rounds[0].themes[0].questions[0];
  expect(moveContent(q,1,1)).toBe(false);
  expect(moveContent(q,1,-1)).toBe(true);
  expect(Array.from(q.element.querySelectorAll("atom"), a=>a.textContent)).toEqual(["@p.mp3","first","","answer"]);
});
