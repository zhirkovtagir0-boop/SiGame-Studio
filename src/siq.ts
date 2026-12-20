import JSZip from "jszip";
import type { PackageView, RoundView, ThemeView, QuestionView } from "./model";

function directChild(parent: Element, name: string): Element | null {
  return Array.from(parent.children).find(el => el.tagName === name) ?? null;
}
function directChildren(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter(el => el.tagName === name);
}
function questionText(question: Element): string {
  const params = directChild(question, "params");
  const param = params && directChildren(params, "param").find(p => p.getAttribute("name") === "question");
  const item = param && directChild(param, "item");
  if (item) return item.textContent?.trim() ?? "";
  return directChild(question, "question")?.textContent?.trim() ?? "";
}
function setQuestionText(question: Element, value: string): void {
  const params = directChild(question, "params");
  const param = params && directChildren(params, "param").find(p => p.getAttribute("name") === "question");
  const item = param && directChild(param, "item");
  if (item) { item.textContent = value; return; }
  let node = directChild(question, "question");
  if (!node) { node = question.ownerDocument!.createElement("question"); question.appendChild(node); }
  node.textContent = value;
}
function rightAnswer(question: Element): string {
  const right = directChild(question, "right");
  return right ? directChildren(right, "answer").map(a => a.textContent?.trim() ?? "").join("; ") : "";
}
function setRightAnswer(question: Element, value: string): void {
  let right = directChild(question, "right");
  if (!right) { right = question.ownerDocument!.createElement("right"); question.appendChild(right); }
  const answers = directChildren(right, "answer");
  if (answers.length) { answers[0].textContent = value; answers.slice(1).forEach(a => a.remove()); }
  else { const answer = question.ownerDocument!.createElement("answer"); answer.textContent = value; right.appendChild(answer); }
}
function parseDocument(xml: string, archive: JSZip, contentPath: string): PackageView {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("content.xml содержит некорректный XML.");
  const root = document.documentElement;
  if (root.tagName !== "pack" && root.tagName !== "package")
    throw new Error(`Неизвестный корневой элемент <${root.tagName}>. Ожидался <pack> или <package>.`);
  const roundsNode = directChild(root, "rounds");
  const rounds: RoundView[] = roundsNode ? directChildren(roundsNode, "round").map(round => {
    const themesNode = directChild(round, "themes");
    const themes: ThemeView[] = themesNode ? directChildren(themesNode, "theme").map(theme => {
      const questionsNode = directChild(theme, "questions");
      const questions: QuestionView[] = questionsNode ? directChildren(questionsNode, "question").map(q => ({
        element: q, price: q.getAttribute("price") ?? "", text: questionText(q), answer: rightAnswer(q)
      })) : [];
      return { element: theme, name: theme.getAttribute("name") ?? "", questions };
    }) : [];
    return { element: round, name: round.getAttribute("name") ?? "", themes };
  }) : [];
  return {
    document, root, archive, contentPath,
    name: root.getAttribute("name") ?? "Новый пак",
    publisher: root.getAttribute("publisher") ?? "",
    version: root.getAttribute("version") ?? "",
    rounds
  };
}
export async function importSiq(file: File): Promise<PackageView> {
  const archive = await JSZip.loadAsync(file);
  const contentPath = Object.keys(archive.files).find(path =>
    !archive.files[path].dir && path.toLowerCase().endsWith("content.xml"));
  if (!contentPath) throw new Error("В архиве не найден content.xml.");
  const content = archive.file(contentPath);
  if (!content) throw new Error("Не удалось прочитать content.xml.");
  return parseDocument(await content.async("text"), archive, contentPath);
}
export function serializePackage(pkg: PackageView): string {
  return `<?xml version="1.0" encoding="utf-8"?>\n${new XMLSerializer().serializeToString(pkg.document)}`;
}
export async function exportSiq(pkg: PackageView): Promise<Blob> {
  // Меняем только XML; исходные медиа и прочие файлы архива остаются на месте.
  pkg.archive.file(pkg.contentPath, serializePackage(pkg));
  return pkg.archive.generateAsync({ type: "blob", compression: "DEFLATE" });
}
export function updatePackageName(pkg: PackageView, value: string): void {
  pkg.root.setAttribute("name", value); pkg.name = value;
}
export function updateRoundName(round: RoundView, value: string): void {
  round.element.setAttribute("name", value); round.name = value;
}
export function updateThemeName(theme: ThemeView, value: string): void {
  theme.element.setAttribute("name", value); theme.name = value;
}
export function updateQuestion(question: QuestionView, patch: { price?: string; text?: string; answer?: string }): void {
  if (patch.price !== undefined) { question.element.setAttribute("price", patch.price); question.price = patch.price; }
  if (patch.text !== undefined) { setQuestionText(question.element, patch.text); question.text = patch.text; }
  if (patch.answer !== undefined) { setRightAnswer(question.element, patch.answer); question.answer = patch.answer; }
}

function namedElement(doc: XMLDocument, name: string, attrs: Record<string, string> = {}): Element {
  const element = doc.createElement(name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

export function addRound(pkg: PackageView): void {
  let roundsNode = directChild(pkg.root, "rounds");
  if (!roundsNode) {
    roundsNode = namedElement(pkg.document, "rounds");
    pkg.root.appendChild(roundsNode);
  }
  const round = namedElement(pkg.document, "round", { name: "Новый раунд" });
  round.appendChild(namedElement(pkg.document, "themes"));
  roundsNode.appendChild(round);
  pkg.rounds.push({ element: round, name: "Новый раунд", themes: [] });
}

export function removeRound(pkg: PackageView, index: number): void {
  const round = pkg.rounds[index];
  if (!round) return;
  round.element.remove();
  pkg.rounds.splice(index, 1);
}

export function addTheme(pkg: PackageView, roundIndex: number): void {
  const round = pkg.rounds[roundIndex];
  if (!round) return;
  let themesNode = directChild(round.element, "themes");
  if (!themesNode) {
    themesNode = namedElement(pkg.document, "themes");
    round.element.appendChild(themesNode);
  }
  const theme = namedElement(pkg.document, "theme", { name: "Новая тема" });
  theme.appendChild(namedElement(pkg.document, "questions"));
  themesNode.appendChild(theme);
  round.themes.push({ element: theme, name: "Новая тема", questions: [] });
}

export function removeTheme(round: RoundView, themeIndex: number): void {
  const theme = round.themes[themeIndex];
  if (!theme) return;
  theme.element.remove();
  round.themes.splice(themeIndex, 1);
}

export function addQuestion(pkg: PackageView, roundIndex: number, themeIndex: number): void {
  const theme = pkg.rounds[roundIndex]?.themes[themeIndex];
  if (!theme) return;
  let questionsNode = directChild(theme.element, "questions");
  if (!questionsNode) {
    questionsNode = namedElement(pkg.document, "questions");
    theme.element.appendChild(questionsNode);
  }
  const question = namedElement(pkg.document, "question", { price: "100" });
  const params = namedElement(pkg.document, "params");
  const param = namedElement(pkg.document, "param", { name: "question", type: "content" });
  param.appendChild(namedElement(pkg.document, "item", { type: "text" }));
  params.appendChild(param);
  question.appendChild(params);
  const right = namedElement(pkg.document, "right");
  right.appendChild(namedElement(pkg.document, "answer"));
  question.appendChild(right);
  questionsNode.appendChild(question);
  theme.questions.push({ element: question, price: "100", text: "", answer: "" });
}

export function removeQuestion(theme: ThemeView, questionIndex: number): void {
  const question = theme.questions[questionIndex];
  if (!question) return;
  question.element.remove();
  theme.questions.splice(questionIndex, 1);
}
