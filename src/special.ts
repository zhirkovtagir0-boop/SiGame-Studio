import type { QuestionView } from "./model";
import { canEditType, questionType, updateType, questionAnswers } from "./siq";
const children = (parent: Element, name: string) =>
  Array.from(parent.children).filter(
    (x) =>
      x.localName === name &&
      (x.namespaceURI === parent.namespaceURI || x.namespaceURI === null),
  );
const child = (p: Element, n: string) => children(p, n)[0];
const make = (p: Element, n: string) =>
  p.ownerDocument!.createElementNS(
    p.namespaceURI,
    p.prefix ? p.prefix + ":" + n : n,
  );
const ensure = (p: Element, n: string) =>
  child(p, n) ?? p.appendChild(make(p, n));
function params(q: QuestionView, n: string) {
  const p = child(q.element, "params");
  return p
    ? children(p, "param").filter((x) => x.getAttribute("name") === n)
    : [];
}
function create(q: QuestionView, n: string, type?: string) {
  const p = ensure(q.element, "params"),
    el = make(p, "param");
  el.setAttribute("name", n);
  if (type) el.setAttribute("type", type);
  p.append(el);
  return el;
}
function plain(e: Element) {
  return (
    !e.children.length && !e.hasAttribute("ref") && !e.hasAttribute("isRef")
  );
}
export function readSimple(q: QuestionView, n: string) {
  const ps = params(q, n),
    e = ps[0];
  return {
    value: e?.textContent ?? "",
    present: !!e,
    editable:
      canEditType(q) &&
      ps.length < 2 &&
      (!e ||
        ((!e.hasAttribute("type") || e.getAttribute("type") === "simple") &&
          plain(e))),
  };
}
export function writeSimple(q: QuestionView, n: string, v: string) {
  if (!readSimple(q, n).editable) return;
  const e = params(q, n)[0] ?? create(q, n);
  for (const node of Array.from(e.childNodes))
    if (node.nodeType === 3 || node.nodeType === 4) node.remove();
  e.append(v);
}
export const secretTypes = ["secret", "secretPublicPrice", "secretNoQuestion"];
export function readPrice(q: QuestionView) {
  const ps = params(q, "price"),
    p = ps[0],
    e = p && child(p, "numberSet"),
    base =
      /^\d+$/.test(q.price) && Number(q.price) <= 2147483647 ? q.price : "100";
  return {
    minimum: e?.getAttribute("minimum") ?? (e ? "0" : base),
    maximum: e?.getAttribute("maximum") ?? (e ? "0" : base),
    step: e?.getAttribute("step") ?? "0",
    present: !!p,
    editable:
      canEditType(q) &&
      ps.length < 2 &&
      (!p ||
        (p.getAttribute("type") === "numberSet" &&
          p.children.length === 1 &&
          !!e &&
          !p.hasAttribute("ref") &&
          !p.hasAttribute("isRef"))),
  };
}
type RangeKey = "minimum" | "maximum" | "step";
export function writePrice(q: QuestionView, k: RangeKey, v: string) {
  const r = readPrice(q);
  if (!r.editable) return;
  let p = params(q, "price")[0];
  if (!p) {
    p = create(q, "price", "numberSet");
    const e = make(p, "numberSet");
    for (const a of ["minimum", "maximum", "step"] as const)
      e.setAttribute(a, r[a]);
    p.append(e);
  }
  child(p, "numberSet")!.setAttribute(k, v);
}
export function changeQuestionType(q: QuestionView, t: string) {
  updateType(q, t);
  if (secretTypes.includes(questionType(q))) {
    if (!readPrice(q).present) writePrice(q, "minimum", readPrice(q).minimum);
    if (!readSimple(q, "selectionMode").present)
      writeSimple(q, "selectionMode", "exceptCurrent");
  }
}
export function readOptions(q: QuestionView) {
  const ps = params(q, "answerOptions"),
    g = ps[0];
  const opts = g
    ? children(g, "param").map((p) => {
        const i = child(p, "item");
        return {
          label: p.getAttribute("name") ?? "",
          value: i?.textContent ?? "",
          editable:
            p.getAttribute("type") === "content" &&
            p.children.length === 1 &&
            !!i &&
            i.getAttribute("type") === "text" &&
            plain(i),
          p,
          i,
        };
      })
    : [];
  return {
    present: !!g,
    editable:
      canEditType(q) &&
      ps.length < 2 &&
      (!g ||
        (g.getAttribute("type") === "group" &&
          !g.hasAttribute("ref") &&
          !g.hasAttribute("isRef") &&
          g.children.length === opts.length &&
          opts.every((o) => o.label) &&
          new Set(opts.map((o) => o.label)).size === opts.length)),
    options: opts,
  };
}
export function addOption(q: QuestionView) {
  const r = readOptions(q);
  if (!r.editable) return;
  const label = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    .split("")
    .find((c) => !r.options.some((o) => o.label === c));
  if (!label) return;
  const g =
      params(q, "answerOptions")[0] ?? create(q, "answerOptions", "group"),
    p = make(g, "param"),
    i = make(p, "item");
  p.setAttribute("name", label);
  p.setAttribute("type", "content");
  i.setAttribute("type", "text");
  p.append(i);
  g.append(p);
}
export function updateOption(q: QuestionView, index: number, value: string) {
  const r = readOptions(q),
    o = r.options[index];
  if (r.editable && o?.editable) o.i!.textContent = value;
}
export function removeOption(q: QuestionView, index: number) {
  const r = readOptions(q),
    o = r.options[index];
  if (r.editable && o?.editable) o.p.remove();
}
export function chooseCorrect(q: QuestionView, label: string) {
  if (
    !readOptions(q).options.some((o) => o.label === label) ||
    !canEditType(q) ||
    questionAnswers(q).some((a) => !plain(a))
  )
    return;
  const p = ensure(q.element, "right");
  for (const a of questionAnswers(q)) a.remove();
  const a = make(p, "answer");
  a.textContent = label;
  p.append(a);
  q.answer = label;
}
export function changeAnswerType(q: QuestionView, t: string) {
  writeSimple(q, "answerType", t);
  if (readSimple(q, "answerType").value !== t) return;
  if (t === "number" && !readSimple(q, "answerDeviation").present)
    writeSimple(q, "answerDeviation", "0");
  if (t === "select" && !readOptions(q).present) {
    addOption(q);
    addOption(q);
  }
}
const nat = (v: string) => /^\d+$/.test(v) && Number(v) <= 2147483647;
export function checkSpecial(q: QuestionView) {
  const errors: string[] = [];
  if (!canEditType(q)) return errors;
  const t = questionType(q),
    a = readSimple(q, "answerType").value,
    d = readSimple(q, "answerDuration");
  if (d.present && d.editable && d.value && !nat(d.value))
    errors.push("Время ответа: целое число от 0 до 2147483647.");
  if (secretTypes.includes(t)) {
    const p = readPrice(q);
    if (
      p.editable &&
      (![p.minimum, p.maximum, p.step].every(nat) ||
        Number(p.minimum) > Number(p.maximum) ||
        Number(p.step) > Number(p.maximum) - Number(p.minimum))
    )
      errors.push("Цена: 0 ≤ минимум ≤ максимум, шаг не больше разницы.");
    const s = readSimple(q, "selectionMode");
    if (s.editable && s.value && !["any", "exceptCurrent"].includes(s.value))
      errors.push("Неизвестный режим выбора игрока.");
  }
  if (t === "secretNoQuestion") return errors;
  if (a === "number") {
    const e = readSimple(q, "answerDeviation"),
      v = questionAnswers(q)[0]?.textContent?.trim() ?? "";
    if (e.editable && e.value && !nat(e.value))
      errors.push("Допуск ответа: неотрицательное целое число.");
    if (
      !/^[+-]?\d+$/.test(v) ||
      Number(v) < -2147483648 ||
      Number(v) > 2147483647
    )
      errors.push("Числовой ответ должен быть целым числом Int32.");
  }
  if (a === "select") {
    const r = readOptions(q),
      right = questionAnswers(q)[0]?.textContent?.trim();
    if (
      r.editable &&
      (r.options.length < 2 ||
        r.options.some((o) => o.editable && !o.value.trim()) ||
        !r.options.some((o) => o.label === right))
    )
      errors.push(
        "Заполните не менее двух вариантов и укажите правильную букву.",
      );
  }
  return errors;
}
