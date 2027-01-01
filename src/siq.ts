import JSZip from "jszip";
import type { PackageView, RoundView, ThemeView, QuestionView } from "./model";

const MiB = 1024 * 1024;
export const limits = { archive: 128 * MiB, expanded: 256 * MiB, xml: 8 * MiB, media: 64 * MiB, entries: 8192 } as const;

const V5_NAMESPACE = "https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd";
export type MediaType = "image" | "audio" | "video";
const categories: Record<MediaType, string> = { image: "Images", audio: "Audio", video: "Video" };
const mediaExtensions: Record<MediaType, string[]> = {
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp"],
  audio: ["mp3", "wav", "ogg", "m4a", "aac", "flac", "wma"],
  video: ["mp4", "webm", "mov", "mkv", "avi", "wmv"],
};

function directChildren(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter(el => el.localName === name && (el.namespaceURI === parent.namespaceURI || el.namespaceURI === null));
}
function directChild(parent: Element, name: string): Element | null {
  return directChildren(parent, name)[0] ?? null;
}
function make(parent: Element, name: string, attrs: Record<string, string> = {}): Element {
  const element = parent.ownerDocument!.createElementNS(parent.namespaceURI, parent.prefix ? parent.prefix + ":" + name : name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}
function ensure(parent: Element, name: string): Element {
  const existing = directChild(parent, name);
  if (existing) return existing;
  const node = make(parent, name);
  parent.appendChild(node);
  return node;
}
function isLegacy(question: Element): boolean {
  if (directChild(question, "params")) return false;
  const version = Number(question.ownerDocument!.documentElement.getAttribute("version") || "5");
  return !!directChild(question, "scenario") || version < 5;
}
function questionParam(question: Element): Element | null {
  const params = directChild(question, "params");
  return params ? directChildren(params, "param").find(p => p.getAttribute("name") === "question") ?? null : null;
}
function contentContainer(question: Element): Element {
  if (isLegacy(question)) return ensure(question, "scenario");
  let param = questionParam(question);
  if (param) {
    if (param.getAttribute("type") && param.getAttribute("type") !== "content")
      throw new Error("У вопроса нестандартный параметр; его структура сохранена без изменений.");
    return param;
  }
  const params = ensure(question, "params");
  param = make(params, "param", { name: "question", type: "content" });
  params.appendChild(param);
  return param;
}
export interface ContentEntry {
  element: Element;
  type: string;
  value: string;
  editable: boolean;
  reference: boolean;
}
function modernContent(param: Element): ContentEntry[] {
  return directChildren(param, "item").map(element => ({
    element, type: element.getAttribute("type") || "text", value: element.textContent ?? "",
    editable: (element.getAttribute("type") || "text") === "text" && !element.children.length && element.getAttribute("isRef")?.toLowerCase() !== "true",
    reference: element.getAttribute("isRef")?.toLowerCase() === "true"
  }));
}
function legacyContent(atoms: Element[]): ContentEntry[] {
  return atoms.map(element => {
    const type = element.getAttribute("type") || "text";
    const text = element.textContent ?? "";
    const reference = type !== "text" && type !== "say" && text.startsWith("@");
    return { element, type: type === "voice" ? "audio" : type, value: reference ? text.slice(1) : text,
      editable: (type === "text" || type === "say") && !element.children.length, reference };
  });
}
function isContentParam(param: Element): boolean {
  return !param.getAttribute("type") || param.getAttribute("type") === "content";
}
export function questionContent(question: QuestionView): ContentEntry[] {
  const q = question.element;
  const param = questionParam(q);
  if (param && isContentParam(param)) return modernContent(param);
  const scenario = directChild(q, "scenario");
  if (scenario) {
    const atoms = directChildren(scenario, "atom");
    const marker = atoms.findIndex(a => a.getAttribute("type") === "marker");
    return legacyContent(marker === -1 ? atoms : atoms.slice(0, marker));
  }
  const old = directChild(q, "question");
  if (old) return [{ element: old, type: "text", value: old.textContent ?? "", editable: !old.children.length, reference: false }];
  return [];
}
/** Read-only answer reveal content, separate from accepted answer strings.
 * Mirrors official QuestionParameterNames.Answer and legacy marker split.
 * Unknown/ambiguous answer parameters are preserved but not interpreted. */
export function answerContent(question: QuestionView): { entries: ContentEntry[]; unsupported: boolean } {
  const q = question.element;
  const params = directChild(q, "params");
  if (params) {
    const answers = directChildren(params, "param").filter(p => p.getAttribute("name") === "answer");
    if (answers.length) {
      const answer = answers[0];
      if (answers.length !== 1 || !isContentParam(answer) || answer.hasAttribute("ref") || answer.hasAttribute("isRef"))
        return { entries: [], unsupported: true };
      return { entries: modernContent(answer).map(e => ({...e, editable: false})),
        unsupported: answer.children.length !== directChildren(answer, "item").length };
    }
  }
  const scenario = directChild(q, "scenario");
  if (scenario) {
    const atoms = directChildren(scenario, "atom");
    const marker = atoms.findIndex(a=>a.getAttribute("type") === "marker");
    if (marker >= 0) return { entries: legacyContent(atoms.slice(marker+1).filter(a=>a.getAttribute("type") !== "marker")).map(e=>({...e,editable:false})), unsupported:false };
  }
  return { entries: [], unsupported: false };
}
export function canAddContent(question: QuestionView): boolean {
  const param = questionParam(question.element);
  return !param || !param.getAttribute("type") || param.getAttribute("type") === "content";
}
export function questionAnswers(question: QuestionView): Element[] {
  const right = directChild(question.element, "right");
  return right ? directChildren(right, "answer") : [];
}
function refresh(question: QuestionView): void {
  question.text = questionContent(question).filter(c => c.editable).map(c => c.value).join("\n");
  question.answer = questionAnswers(question).map(a => a.textContent ?? "").join("; ");
}
function view(question: Element): QuestionView {
  const result = { element: question, price: question.getAttribute("price") ?? "", text: "", answer: "" };
  refresh(result);
  return result;
}
function appendContent(question: QuestionView, type: string, value: string, reference = false): Element {
  const q = question.element;
  const legacy = isLegacy(q);
  const old = directChild(q, "question");
  const container = contentContainer(q);
  // Only migrate the old, plain-text compatibility format when the user explicitly adds content.
  if (old && !old.children.length) {
    const element = make(container, legacy ? "atom" : "item", { type: "text" });
    element.textContent = old.textContent;
    container.appendChild(element);
    old.remove();
  }
  const element = make(container, legacy ? "atom" : "item",
    { type: legacy && type === "audio" ? "voice" : type, ...(!legacy && reference ? { isRef: "True" } : {}) });
  element.textContent = legacy && reference ? "@" + value : value;
  const marker = legacy ? directChildren(container, "atom").find(a => a.getAttribute("type") === "marker") : null;
  container.insertBefore(element, marker ?? null);
  refresh(question);
  return element;
}
export function addText(question: QuestionView): void { appendContent(question, "text", ""); }
export function updateContent(question: QuestionView, entry: ContentEntry, value: string): void {
  if (!entry.editable || !questionContent(question).some(c => c.element === entry.element)) return;
  entry.element.textContent = value;
  refresh(question);
}
export function removeContent(question: QuestionView, entry: ContentEntry): void {
  if (!questionContent(question).some(c => c.element === entry.element)) return;
  entry.element.remove();
  refresh(question);
}
export function addAnswer(question: QuestionView): void {
  const right = ensure(question.element, "right");
  right.appendChild(make(right, "answer"));
  refresh(question);
}
export function updateAnswer(question: QuestionView, element: Element, value: string): void {
  if (!questionAnswers(question).includes(element) || element.children.length) return;
  element.textContent = value;
  refresh(question);
}
export function removeAnswer(question: QuestionView, element: Element): void {
  if (!questionAnswers(question).includes(element)) return;
  element.remove();
  refresh(question);
}
export const modernTypes: Record<string, string> = {
  "": "По правилам раунда", simple: "Обычный", stake: "Со ставкой",
  stakeAll: "Ставка для всех", withButton: "С кнопкой", secret: "Кот в мешке", secretPublicPrice: "Кот с объявленной ценой", secretNoQuestion: "Подарок", forYourself: "Для себя", noRisk: "Без риска", forAll: "Для всех"
};
export function questionType(question: QuestionView): string {
  return question.element.getAttribute("type") ?? directChild(question.element, "type")?.getAttribute("name") ?? "";
}
export function canEditType(question: QuestionView): boolean {
  return !isLegacy(question.element) && !directChild(question.element, "type") && !directChild(question.element, "script")
    && Object.hasOwn(modernTypes, questionType(question));
}
export function updateType(question: QuestionView, value: string): void {
  if (!canEditType(question) || !Object.hasOwn(modernTypes, value)) return;
  if (value) question.element.setAttribute("type", value);
  else question.element.removeAttribute("type");
}
function themeView(theme: Element): ThemeView {
  const questions = directChild(theme, "questions");
  return { element: theme, name: theme.getAttribute("name") ?? "",
    questions: questions ? directChildren(questions, "question").map(view) : [] };
}
function roundView(round: Element): RoundView {
  const themes = directChild(round, "themes");
  return { element: round, name: round.getAttribute("name") ?? "",
    themes: themes ? directChildren(themes, "theme").map(themeView) : [] };
}

/** Exchange only two known sibling slots. Unknown elements, whitespace,
 * comments and legacy scenario markers keep their original positions. */
function moveSibling<T extends {element: Element}>(items: T[], index: number, direction: -1 | 1): boolean {
  if (direction !== -1 && direction !== 1) return false;
  const target = index + direction, a = items[index], b = items[target];
  if (!a || !b || !a.element.parentNode || a.element.parentNode !== b.element.parentNode) return false;
  const parent = a.element.parentNode;
  const placeholder = a.element.ownerDocument!.createComment("");
  parent.replaceChild(placeholder, a.element);
  parent.replaceChild(a.element, b.element);
  parent.replaceChild(b.element, placeholder);
  [items[index], items[target]] = [b, a];
  return true;
}
function duplicateSibling<T extends {element: Element}>(items: T[], index: number, toView: (el: Element) => T): boolean {
  const item = items[index];
  if (!item || !item.element.parentNode) return false;
  const copy = item.element.cloneNode(true) as Element;
  item.element.parentNode.insertBefore(copy, item.element.nextSibling);
  items.splice(index + 1, 0, toView(copy));
  return true;
}
export function moveRound(pkg: PackageView, index: number, direction: -1 | 1): boolean {
  return moveSibling(pkg.rounds, index, direction);
}
export function moveTheme(round: RoundView, index: number, direction: -1 | 1): boolean {
  return moveSibling(round.themes, index, direction);
}
export function moveQuestion(theme: ThemeView, index: number, direction: -1 | 1): boolean {
  return moveSibling(theme.questions, index, direction);
}
export function moveContent(question: QuestionView, index: number, direction: -1 | 1): boolean {
  const moved = moveSibling(questionContent(question), index, direction);
  if (moved) refresh(question);
  return moved;
}
export function duplicateRound(pkg: PackageView, index: number): boolean {
  return duplicateSibling(pkg.rounds, index, roundView);
}
export function duplicateTheme(round: RoundView, index: number): boolean {
  return duplicateSibling(round.themes, index, themeView);
}
export function duplicateQuestion(theme: ThemeView, index: number): boolean {
  return duplicateSibling(theme.questions, index, view);
}
export function parseDocument(xml: string, archive: JSZip, contentPath: string): PackageView {
  if (/<!DOCTYPE\s/i.test(xml)) throw new Error("DOCTYPE в файле content.xml не поддерживается.");
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("content.xml содержит некорректный XML.");
  const root = document.documentElement;
  if (root.localName !== "pack" && root.localName !== "package")
    throw new Error("Неизвестный корневой элемент <" + root.tagName + ">. Ожидался <pack> или <package>.");
  const roundsNode = directChild(root, "rounds");
  const rounds: RoundView[] = roundsNode ? directChildren(roundsNode, "round").map(roundView) : [];
  return { document, root, archive, contentPath, name: root.getAttribute("name") ?? "Новый пак",
    publisher: root.getAttribute("publisher") ?? "", version: root.getAttribute("version") ?? "", rounds };
}
export function createPackage(): PackageView {
  const pkg = parseDocument('<package xmlns="' + V5_NAMESPACE + '" name="Новый пакет" version="5" language="ru" generator="SiGame Studio"><rounds/></package>', new JSZip(), "content.xml");
  addRound(pkg);
  addTheme(pkg, 0);
  addQuestion(pkg, 0, 0);
  return pkg;
}
// Loaded JSZip entries expose ZIP directory sizes on their compressed object.
const newEntrySizes = new WeakMap<JSZip.JSZipObject, number>();
function entrySize(entry: JSZip.JSZipObject): number | undefined {
  const data = (entry as JSZip.JSZipObject & { _data?: { uncompressedSize?: number; byteLength?: number } })._data;
  return newEntrySizes.get(entry) ?? data?.uncompressedSize ?? data?.byteLength;
}
function archiveSize(archive: JSZip): number {
  return Object.values(archive.files).reduce((sum, entry) => sum + (entry.dir ? 0 : entrySize(entry) ?? 0), 0);
}
export function copyArchive(source: JSZip): JSZip {
  const copy = new JSZip();
  copy.files = Object.assign(Object.create(null), source.files);
  (copy as JSZip & { comment?: string }).comment = (source as JSZip & { comment?: string }).comment;
  return copy;
}
function checkArchive(archive: JSZip): void {
  const entries = Object.entries(archive.files);
  if (entries.length > limits.entries) throw new Error("Слишком много файлов в архиве.");
  if (entries.some(([path, entry]) => {
    const original = entry.unsafeOriginalName ?? path;
    return original !== path || /^[\\/]|^[A-Za-z]:|\\|[\x00-\x1f]|(^|\/)\.\.(\/|$)/.test(original);
  })) throw new Error("В архиве есть недопустимые пути к файлам.");
  if (archiveSize(archive) > limits.expanded) throw new Error("Содержимое распакованного архива превышает 256 МБ.");
}
interface BytesStream {
  on(event:"data", callback:(chunk:Uint8Array)=>void): BytesStream;
  on(event:"error", callback:(error:Error)=>void): BytesStream;
  on(event:"end", callback:()=>void): BytesStream;
  resume():void;
  pause():void;
}
function boundedEntry(entry: JSZip.JSZipObject, maximum: number, message: string): Promise<ArrayBuffer[]> {
  if ((entrySize(entry) ?? 0) > maximum) return Promise.reject(new Error(message));
  const stream = (entry as JSZip.JSZipObject & { internalStream(type:string):BytesStream }).internalStream("uint8array");
  return new Promise((resolve, reject) => {
    const chunks: ArrayBuffer[] = [];
    let total = 0;
    stream.on("data", (chunk: Uint8Array) => {
      total += chunk.byteLength;
      if (total > maximum) { stream.pause(); reject(new Error(message)); return; }
      chunks.push(Uint8Array.from(chunk).buffer);
    }).on("error", reject).on("end", () => resolve(chunks));
    stream.resume();
  });
}
async function boundedXml(entry: JSZip.JSZipObject): Promise<string> {
  const chunks = await boundedEntry(entry, limits.xml, "Файл content.xml слишком большой (максимум 8 МБ).");
  try {
    const first = new Uint8Array(chunks[0] ?? new ArrayBuffer(0));
    const encoding = first[0] === 0xff && first[1] === 0xfe ? "utf-16le"
      : first[0] === 0xfe && first[1] === 0xff ? "utf-16be" : "utf-8";
    const decoder = new TextDecoder(encoding, { fatal:true });
    return chunks.map(chunk=>decoder.decode(chunk, { stream:true })).join("") + decoder.decode();
  } catch { throw new Error("content.xml должен быть в кодировке UTF-8 или UTF-16 с BOM."); }
}
export async function previewMedia(pkg: PackageView, path: string, mime: string): Promise<Blob> {
  const entry = pkg.archive.file(path);
  if (!entry) throw new Error("Вложение отсутствует в архиве.");
  const chunks = await boundedEntry(entry, limits.media, "Предпросмотр недоступен для вложений больше 64 МБ.");
  return new Blob(chunks, { type:mime });
}
export async function openArchive(file: Blob): Promise<JSZip> {
  if (file.size > limits.archive) throw new Error("Пакет больше 128 МБ.");
  let archive: JSZip;
  try { archive = await JSZip.loadAsync(file); }
  catch { throw new Error("Файл не является читаемым архивом SIQ/ZIP."); }
  checkArchive(archive);
  return archive;
}
export async function importSiq(file: Blob): Promise<PackageView> {
  const archive = await openArchive(file);
  const paths = Object.keys(archive.files).filter(path => !archive.files[path].dir && /(^|\/)content\.xml$/i.test(path));
  const contentPath = paths.find(path => path === "content.xml") ?? (paths.length === 1 ? paths[0] : undefined);
  if (!contentPath) throw new Error(paths.length ? "В архиве найдено несколько файлов content.xml." : "В архиве не найден content.xml.");
  return parseDocument(await boundedXml(archive.file(contentPath)!), archive, contentPath);
}
export function serializePackage(pkg: PackageView): string {
  // Chromium may re-emit the source declaration when serializing an imported document.
  const xml = new XMLSerializer().serializeToString(pkg.document)
    .replace(/^\uFEFF?<\?xml\s[^?]*\?>\r?\n?/i, "");
  return '<?xml version="1.0" encoding="utf-8"?>\n' + xml;
}
export async function exportSiq(pkg: PackageView): Promise<Blob> {
  const xml = serializePackage(pkg);
  if (new TextEncoder().encode(xml).byteLength > limits.xml) throw new Error("Файл content.xml слишком большой (максимум 8 МБ).");
  // Exercise the same parser before offering a file that cannot be reopened.
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.querySelector("parsererror")) throw new Error("В пакете недопустимые символы XML. Проверь текст вопросов и названия.");
  const archive = copyArchive(pkg.archive);
  // Files already using DEFLATE can be copied without decompressing them.
  archive.file(pkg.contentPath, xml, { compression: "DEFLATE" });
  checkArchive(archive);
  const blob = await archive.generateAsync({ type: "blob", compression: "DEFLATE", streamFiles: true });
  if (blob.size > limits.archive) throw new Error("Готовый пакет больше 128 МБ. Уменьши размер вложений.");
  return blob;
}
function folderPrefix(pkg: PackageView): string {
  return pkg.contentPath.slice(0, pkg.contentPath.lastIndexOf("/") + 1);
}
export async function addMedia(pkg: PackageView, question: QuestionView, file: File, type: MediaType): Promise<void> {
  if (!canAddContent(question)) throw new Error("Нестандартный формат вопроса не поддерживает добавление медиа.");
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!mediaExtensions[type].includes(extension)) throw new Error("Формат файла не поддерживается для выбранного типа медиа.");
  if (!file.size) throw new Error("Файл пуст.");
  if (file.size > limits.media) throw new Error("Одно вложение не может превышать 64 МБ.");
  if (archiveSize(pkg.archive) + file.size > limits.expanded || Object.keys(pkg.archive.files).length + 4 > limits.entries)
    throw new Error("В пакете слишком много вложений или они занимают слишком много места.");
  // Use native collection paths and a portable unique filename. Never overwrite an existing asset.
  const safe = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_").replace(/^\.+/, "") || "media." + extension;
  const dot = safe.lastIndexOf(".");
  const base = safe.slice(0, dot);
  const suffix = safe.slice(dot);
  const category = categories[type];
  const prefix = folderPrefix(pkg) + category + "/";
  const occupied = new Set(Object.keys(pkg.archive.files).map(path => {
    try { return decodeURIComponent(path).toLowerCase(); } catch { return path.toLowerCase(); }
  }));
  let name = safe;
  for (let n = 2; occupied.has((prefix + name).toLowerCase()); n++) name = base + "-" + n + suffix;
  // Read before changing either the XML or the ZIP, so a failed attachment cannot half-edit the question.
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("Не удалось прочитать файл."));
    reader.readAsArrayBuffer(file);
  });
  const files = directChild(pkg.root, "files");
  // Existing hash manifests are optional. If present, add the new file hash where Web Crypto is available.
  let hash: string | undefined;
  if (files && globalThis.crypto?.subtle) {
    hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  const archive = copyArchive(pkg.archive);
  // Store new Unicode filenames verbatim; current SIGame loaders can resolve them
  // directly. The reader still recognizes the escaped names in legacy packages.
  const path = prefix + name;
  archive.file(path, bytes);
  newEntrySizes.set(archive.file(path)!, file.size);
  appendContent(question, type, name, true);
  pkg.archive = archive;
  if (files && hash) files.appendChild(make(files, "file", { name: category + "/" + name, hash }));
}
export function archiveMediaPath(pkg: PackageView, entry: ContentEntry): string | undefined {
  if (!entry.reference || !Object.hasOwn(categories, entry.type)) return undefined;
  const category = categories[entry.type as MediaType] + "/";
  for (const prefix of new Set([folderPrefix(pkg) + category, category])) {
    for (const candidate of [prefix + entry.value, prefix + encodeURIComponent(entry.value)]) {
      if (pkg.archive.file(candidate)) return candidate;
    }
    const found = Object.keys(pkg.archive.files).find(path => {
      if (pkg.archive.files[path].dir || !path.startsWith(prefix)) return false;
      const filename = path.slice(prefix.length);
      if (filename === entry.value) return true;
      try { return decodeURIComponent(filename) === entry.value; }
      catch { return false; }
    });
    if (found) return found;
  }
  return undefined;
}
export function updatePackageName(pkg: PackageView, value: string): void {
  pkg.root.setAttribute("name", value); pkg.name = value;
}
export function updatePublisher(pkg: PackageView, value: string): void {
  pkg.root.setAttribute("publisher", value); pkg.publisher = value;
}
export function updateRoundName(round: RoundView, value: string): void {
  round.element.setAttribute("name", value); round.name = value;
}
export function updateRoundType(round: RoundView, type: string): void {
  if (type !== "standard" && type !== "final") return;
  round.element.setAttribute("type", type);
}
export function updateThemeName(theme: ThemeView, value: string): void {
  theme.element.setAttribute("name", value); theme.name = value;
}
export function updateQuestion(question: QuestionView, patch: { price?: string; text?: string; answer?: string }): void {
  if (patch.price !== undefined) { question.element.setAttribute("price", patch.price); question.price = patch.price; }
  if (patch.text !== undefined) {
    const entry = questionContent(question).find(c => c.editable);
    if (entry) updateContent(question, entry, patch.text);
    else appendContent(question, "text", patch.text);
  }
  if (patch.answer !== undefined) {
    if (!questionAnswers(question).length) addAnswer(question);
    updateAnswer(question, questionAnswers(question)[0], patch.answer);
  }
}
export function addRound(pkg: PackageView): void {
  const rounds = ensure(pkg.root, "rounds");
  const round = make(rounds, "round", { name: "Новый раунд" });
  round.appendChild(make(round, "themes")); rounds.appendChild(round);
  pkg.rounds.push({ element: round, name: "Новый раунд", themes: [] });
}
export function removeRound(pkg: PackageView, index: number): void {
  const round = pkg.rounds[index]; if (!round) return;
  round.element.remove(); pkg.rounds.splice(index, 1);
}
export function addTheme(pkg: PackageView, roundIndex: number): void {
  const round = pkg.rounds[roundIndex]; if (!round) return;
  const themes = ensure(round.element, "themes");
  const theme = make(themes, "theme", { name: "Новая тема" });
  theme.appendChild(make(theme, "questions")); themes.appendChild(theme);
  round.themes.push({ element: theme, name: "Новая тема", questions: [] });
}
export function removeTheme(round: RoundView, themeIndex: number): void {
  const theme = round.themes[themeIndex]; if (!theme) return;
  theme.element.remove(); round.themes.splice(themeIndex, 1);
}
export function addQuestion(pkg: PackageView, roundIndex: number, themeIndex: number): void {
  const round = pkg.rounds[roundIndex]; const theme = round?.themes[themeIndex]; if (!theme) return;
  const questions = ensure(theme.element, "questions");
  const previous = theme.questions.at(-1);
  const price = round.element.getAttribute("type") === "final" ? 0
    : previous && Number.isInteger(Number(previous.price)) && Number(previous.price) >= 0 ? Math.min(Number(previous.price) + 100, 2147483647) : 100;
  const q = make(questions, "question", { price: String(price) });
  questions.appendChild(q);
  const question = view(q);
  addText(question); addAnswer(question);
  theme.questions.push(question);
}
export function removeQuestion(theme: ThemeView, questionIndex: number): void {
  const question = theme.questions[questionIndex]; if (!question) return;
  question.element.remove(); theme.questions.splice(questionIndex, 1);
}
