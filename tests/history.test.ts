// @vitest-environment jsdom
import { expect, it } from "vitest";
import { EditHistory, restore, snapshot } from "../src/history";
import { addMedia, addQuestion, createPackage, questionContent, updateQuestion } from "../src/siq";
import { inspectPackage } from "../src/validation";

it("undoes and redoes changes without sharing mutated XML or new ZIP entries", async () => {
  const pkg = createPackage();
  const history = new EditHistory();
  const question = pkg.rounds[0].themes[0].questions[0];
  history.record(snapshot(pkg));
  updateQuestion(question, {text:"Первая строка\nВторая", answer:"Ответ"});
  history.record(snapshot(pkg));
  await addMedia(pkg, question, new File(["image bytes"], "pic.png"), "image");
  const previous = restore(history.undo(snapshot(pkg))!);
  expect(previous.rounds[0].themes[0].questions[0].text).toBe("Первая строка\nВторая");
  expect(previous.archive.file("Images/pic.png")).toBeNull();
  const withMedia = restore(history.redo(snapshot(previous))!);
  expect(questionContent(withMedia.rounds[0].themes[0].questions[0])).toHaveLength(2);
  expect(withMedia.archive.file("Images/pic.png")).not.toBeNull();
  const beforeMedia = restore(history.undo(snapshot(withMedia))!);
  history.record(snapshot(beforeMedia));
  addQuestion(beforeMedia, 0, 0);
  expect(history.canRedo).toBe(false);
  expect(beforeMedia.rounds[0].themes[0].questions).toHaveLength(2);
  expect(pkg.rounds[0].themes[0].questions).toHaveLength(1);
});

it("distinguishes unfinished questions, valid empty slots and invalid prices", () => {
  const pkg = createPackage();
  const q = pkg.rounds[0].themes[0].questions[0];
  expect(inspectPackage(pkg).map(i=>i.severity)).toEqual(["warning", "warning"]);
  updateQuestion(q,{price:"-1"});
  expect(inspectPackage(pkg)).toEqual([]);
  updateQuestion(q,{price:"123.5"});
  expect(inspectPackage(pkg)[0]).toMatchObject({severity:"error",question:"0:0:0"});
  updateQuestion(q,{price:"100",text:"Вопрос",answer:"Ответ"});
  expect(inspectPackage(pkg)).toEqual([]);
});
