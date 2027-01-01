// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
  createPackage,
  exportSiq,
  importSiq,
  questionAnswers,
  updateAnswer,
} from "../src/siq";
import {
  changeQuestionType,
  readPrice,
  writePrice,
  readSimple,
  writeSimple,
  changeAnswerType,
  readOptions,
  updateOption,
  chooseCorrect,
  checkSpecial,
} from "../src/special";
describe("special SIQ v5 parameters", () => {
  it("encodes number-set ranges and retains them on switching types and round trip", async () => {
    const p = createPackage(),
      q = p.rounds[0].themes[0].questions[0];
    changeQuestionType(q, "secret");
    writePrice(q, "minimum", "100");
    writePrice(q, "maximum", "500");
    writePrice(q, "step", "100");
    writeSimple(q, "theme", "Тема <&>");
    writeSimple(q, "selectionMode", "any");
    expect(checkSpecial(q)).toEqual([]);
    changeQuestionType(q, "stake");
    changeQuestionType(q, "secretPublicPrice");
    expect(readPrice(q)).toMatchObject({
      minimum: "100",
      maximum: "500",
      step: "100",
    });
    expect(
      q.element.querySelector('param[name="price"]')?.getAttribute("type"),
    ).toBe("numberSet");
    const round = await importSiq(await exportSiq(p));
    const qr = round.rounds[0].themes[0].questions[0];
    expect(readSimple(qr, "theme").value).toBe("Тема <&>");
    expect(readPrice(qr).step).toBe("100");
    writePrice(qr, "step", "501");
    expect(checkSpecial(qr)).not.toEqual([]);
  });
  it("validates numeric and choice answers and locks unfamiliar settings", () => {
    const q = createPackage().rounds[0].themes[0].questions[0];
    changeAnswerType(q, "number");
    updateAnswer(q, questionAnswers(q)[0], "not number");
    expect(checkSpecial(q)).not.toEqual([]);
    updateAnswer(q, questionAnswers(q)[0], "42");
    expect(checkSpecial(q)).toEqual([]);
    changeAnswerType(q, "select");
    updateOption(q, 0, "Первый");
    updateOption(q, 1, "Второй");
    chooseCorrect(q, "B");
    expect(readOptions(q).options.map((o) => o.value)).toEqual([
      "Первый",
      "Второй",
    ]);
    expect(questionAnswers(q)[0].textContent).toBe("B");
    expect(checkSpecial(q)).toEqual([]);
    const p = q.element.querySelector('param[name="answerType"]')!;
    p.setAttribute("type", "future");
    writeSimple(q, "answerType", "number");
    expect(p.textContent).toBe("select");
  });
});
