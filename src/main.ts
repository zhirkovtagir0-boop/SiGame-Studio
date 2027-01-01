import "./style.css";
import {
  importSiq, exportSiq, createPackage, updatePackageName, updatePublisher, updateRoundName, updateRoundType,
  updateThemeName, updateQuestion, addRound, removeRound, addTheme, removeTheme, addQuestion, removeQuestion,
  questionContent, canAddContent, addText, updateContent, removeContent, questionAnswers, addAnswer, updateAnswer, removeAnswer,
  questionType, canEditType, updateType, modernTypes, addMedia, archiveMediaPath, previewMedia,
  moveRound, moveTheme, moveQuestion, moveContent, duplicateRound, duplicateTheme, duplicateQuestion
} from "./siq";
import type { ContentEntry, MediaType } from "./siq";
import { readSimple, writeSimple, readPrice, writePrice, secretTypes, changeQuestionType, changeAnswerType, readOptions, addOption, removeOption, updateOption, chooseCorrect } from "./special";
import type { QuestionView, PackageView } from "./model";
import { EditHistory, snapshot, restore } from "./history";
import { draftInfo, saveDraft, loadDraft, clearDraft } from "./recovery";
import { inspectPackage } from "./validation";
import type { Issue } from "./validation";

const app = document.querySelector<HTMLDivElement>("#app")!;
let current: PackageView | null = null;
let status = "Открой .siq-файл или создай новый пакет";
let dirty = false;
let busy = false;
let previewUrls: string[] = [];
const history = new EditHistory();
let lastEdit: HTMLElement | null = null;
let checks: Issue[] | null = null;
let pendingDraft: Awaited<ReturnType<typeof draftInfo>>;
let recoveryStatus = "";
let recoveryTimer: number | undefined;
let recoveryQueue: Promise<void> = Promise.resolve();
let recoveryGeneration = 0;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!));
const mediaLabels: Record<string, string> = { image: "Картинка", audio: "Аудио", video: "Видео", text: "Текст", say: "Реплика" };
const accepts: Record<MediaType, string> = { image: ".png,.jpg,.jpeg,.gif,.webp,.bmp", audio: ".mp3,.wav,.ogg,.m4a,.aac,.flac,.wma", video: ".mp4,.webm,.mov,.mkv,.avi,.wmv" };

function statusText(message: string): void {
  status = message;
  const node = app.querySelector(".status");
  if (node) node.textContent = message;
}
function updateHistoryButtons(): void {
  const undo = app.querySelector<HTMLButtonElement>("#undo"), redo = app.querySelector<HTMLButtonElement>("#redo");
  if (undo) undo.disabled = busy || !history.canUndo;
  if (redo) redo.disabled = busy || !history.canRedo;
}
function beforeEdit(group?: HTMLElement): void {
  if (!current || (group && lastEdit === group)) return;
  history.record(snapshot(current));
  lastEdit = group ?? null;
  updateHistoryButtons();
}
function updateRecoveryStatus(message: string): void {
  recoveryStatus = message;
  const node = app.querySelector("#recovery-status");
  if (node) node.textContent = message;
}
function scheduleDraft(): void {
  window.clearTimeout(recoveryTimer);
  const generation = ++recoveryGeneration;
  updateRecoveryStatus("Сохраняю черновик…");
  recoveryTimer = window.setTimeout(() => {
    const pkg = current;
    if (!pkg || !dirty || generation !== recoveryGeneration) return;
    const value = snapshot(pkg), name = pkg.name;
    recoveryQueue = recoveryQueue.catch(() => {}).then(async () => {
      if (generation !== recoveryGeneration) return;
      try {
        await saveDraft(value, name);
        if (generation === recoveryGeneration) updateRecoveryStatus("Черновик сохранён в этом браузере");
      } catch {
        if (generation === recoveryGeneration) updateRecoveryStatus("Черновик не сохранился. Скачай .siq, чтобы не потерять правки.");
      }
    });
  }, 550);
}
function removeDraft(): void {
  window.clearTimeout(recoveryTimer);
  ++recoveryGeneration;
  pendingDraft = undefined;
  updateRecoveryStatus("");
  recoveryQueue = recoveryQueue.catch(() => {}).then(() => clearDraft()).catch(() => {});
}
function setPackage(pkg: PackageView, unsaved: boolean): void {
  current = pkg; dirty = unsaved; history.clear(); lastEdit = null; checks = null; pendingDraft = undefined;
}
function travel(direction: "undo" | "redo"): void {
  if (!current || busy) return;
  const next = history[direction](snapshot(current));
  if (!next) return;
  current = restore(next); lastEdit = null;
  changed(direction === "undo" ? "Изменение отменено" : "Изменение возвращено");
  render();
}
function changed(message = "Есть несохранённые изменения"): void {
  dirty = true;
  checks = null;
  app.querySelector("#checks")?.remove();
  scheduleDraft();
  statusText(message);
  const marker = app.querySelector("#dirty");
  if (marker) marker.textContent = "● Не сохранено";
}
function clearPreviews(): void {
  previewUrls.forEach(url => URL.revokeObjectURL(url));
  previewUrls = [];
}
window.addEventListener("beforeunload", e => {
  if (dirty) { e.preventDefault(); e.returnValue = ""; }
});
function canReplace(): boolean {
  if (dirty) return confirm("В пакете есть несохранённые изменения. Закрыть его?");
  return !pendingDraft || confirm("Новый пакет заменит сохранённый здесь черновик. Продолжить?");
}
function filePicker(label: string): string {
  return `<label class="secondary filepick">${label}<input aria-label="${label}" id="file" type="file" accept=".siq,.zip" ${busy ? "disabled" : ""}></label>`;
}
function bindFile(): void {
  app.querySelector<HTMLInputElement>("#file")?.addEventListener("change", async e => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || busy || !canReplace()) return;
    busy = true;
    status = "Открываю " + file.name + "…";
    render();
    try {
      const loaded = await importSiq(file);
      setPackage(loaded, false); removeDraft(); status = "Загружен: " + file.name;
    } catch (err) {
      // Keep the current package (including its unsaved edits) when opening a broken file fails.
      status = "Не удалось открыть: " + (err instanceof Error ? err.message : "неизвестная ошибка");
    } finally { busy = false; render(); }
  });
  app.querySelector<HTMLButtonElement>("#new")?.addEventListener("click", () => {
    if (busy || !canReplace()) return;
    setPackage(createPackage(), true); changed("Создан новый пакет"); render();
  });
  app.querySelector<HTMLButtonElement>("#recover")?.addEventListener("click", async () => {
    if (busy) return;
    busy = true; status = "Восстанавливаю черновик…"; render();
    try {
      const draft = await loadDraft();
      if (!draft) throw new Error("Черновик больше недоступен.");
      setPackage(restore(draft), true);
      status = "Черновик восстановлен";
      updateRecoveryStatus("Черновик сохранён в этом браузере");
    } catch (error) {
      status = error instanceof Error ? error.message : "Не удалось восстановить черновик.";
    } finally { busy = false; render(); }
  });
  app.querySelector<HTMLButtonElement>("#discard-draft")?.addEventListener("click", () => {
    if (busy || !confirm("Удалить сохранённый черновик?")) return;
    removeDraft();
    status = "Черновик удалён"; render();
  });
}
function updateStructure(message: string): void { changed(message); render(); }

function specialMarkup(q: QuestionView,key:string){
 if(!canEditType(q))return "";
 const t=questionType(q),a=readSimple(q,"answerType").value,p=readPrice(q),o=readOptions(q);
 const select=(n:string,label:string,opts:Record<string,string>)=>{const r=readSimple(q,n);return r.editable?`<label class="special-field">${label}<select aria-label="${label}" data-special-select="${key}" data-name="${n}">${Object.entries({...opts,...(Object.hasOwn(opts,r.value)?{}:{[r.value]:r.value})}).map(([v,l])=>`<option value="${esc(v)}" ${r.value===v?"selected":""}>${esc(l)}</option>`).join("")}</select></label>`:`<span class="muted">${label}: нестандартный параметр сохранён</span>`;};
 const input=(n:string,label:string)=>{const r=readSimple(q,n);return r.editable?`<label class="special-field">${label}<input aria-label="${label}" data-special-input="${key}" data-name="${n}" value="${esc(r.value)}"></label>`:"<span class='muted'>Нестандартный параметр сохранён</span>";};
 const price=p.editable?`<div class="special-range">${(["minimum","maximum","step"] as const).map((k,i)=>`<label class="special-field">${["Минимум","Максимум","Шаг"][i]}<input aria-label="${["Минимум","Максимум","Шаг"][i]}" inputmode="numeric" data-special-price="${key}" data-name="${k}" value="${esc(p[k])}"></label>`).join("")}</div><span class="muted small">0–0: границы раунда; шаг 0: выбор границы.</span>`:"<span class='muted'>Нестандартная цена сохранена</span>";
 return `<details class="special-settings" ${t&&t!=="simple"||a&&a!=="text"?"open":""}><summary>Правила вопроса и ответов</summary>
 ${secretTypes.includes(t)?input("theme","Особая тема")+select("selectionMode","Кому передать",{"":"По правилам","exceptCurrent":"Кроме текущего игрока","any":"Любому игроку"})+price:""}
 ${t==="secretNoQuestion"?'<p class="muted">Подарок: вопрос не задаётся.</p>':input("answerDuration","Время ответа (сек, 0 — по умолчанию)")+select("answerType","Формат ответа",{"":"По умолчанию","text":"Текст","number":"Число","select":"Выбор варианта"})+(a==="number"?input("answerDeviation","Допуск числа"):"")+(t==="forAll"?select("completionMode","Завершение",{"":"По правилам","firstCorrect":"Первый правильный"}):"")+(a==="select"?(o.editable?`<div class="special-options">${o.options.map((x,i)=>`<div class="answer-row"><label>${esc(x.label)} <input aria-label="Вариант ${esc(x.label)}" data-special-option="${key}" data-index="${i}" value="${esc(x.value)}" ${x.editable?"":"readonly"}></label><button class="secondary mini" aria-label="Сделать правильным ${esc(x.label)}" data-special-correct="${key}" data-label="${esc(x.label)}">✓</button><button class="danger subtle" aria-label="Удалить вариант ${esc(x.label)}" data-special-remove="${key}" data-index="${i}" ${x.editable?"":"disabled"}>×</button></div>`).join("")}<button class="secondary mini" data-special-add="${key}">＋ Вариант выбора</button><span class="muted small">✓ заменяет правильные ответы буквой выбранного варианта; действие можно отменить.</span></div>`:"<span class='muted'>Нестандартные варианты сохранены</span>"):"")}</details>`;
}

function bindEditor(p: PackageView): void {
  function on<T extends HTMLElement>(selector: string, event: string, action: (el: T) => void): void {
    app.querySelectorAll<T>(selector).forEach(el => el.addEventListener(event, () => { if (!busy) action(el); }));
  }
  const indices = (value: string) => value.split(":").map(Number);
  const questionAt = (value: string) => {
    const [r,t,q] = indices(value);
    return p.rounds[r].themes[t].questions[q];
  };
  // Every operation is a single undo step; restore keyboard focus after
  // rebuilding the editor. Disabled boundary buttons never record changes.
  on<HTMLButtonElement>("[data-structure]", "click", el => {
    const kind = el.dataset.structure!, key = el.dataset.key!, action = el.dataset.action!;
    const parts = indices(key);
    const [r,t,q,i] = parts;
    const duplicate = action === "copy";
    const direction = action === "up" ? -1 : 1;
    beforeEdit();
    const moved = kind === "round" ? (duplicate ? duplicateRound(p,r) : moveRound(p,r,direction))
      : kind === "theme" ? (duplicate ? duplicateTheme(p.rounds[r],t) : moveTheme(p.rounds[r],t,direction))
      : kind === "question" ? (duplicate ? duplicateQuestion(p.rounds[r].themes[t],q) : moveQuestion(p.rounds[r].themes[t],q,direction))
      : !duplicate && moveContent(questionAt([r,t,q].join(":")),i,direction);
    if (!moved) return;
    parts[parts.length-1] += duplicate ? 1 : direction;
    updateStructure(duplicate ? "Создана копия" : "Порядок изменён");
    const selector = '[data-structure="'+kind+'"][data-key="'+parts.join(":")+'"]';
    const target = app.querySelector<HTMLButtonElement>(selector+'[data-action="'+action+'"]:not(:disabled)')
      ?? app.querySelector<HTMLButtonElement>(selector+':not(:disabled)');
    target?.focus({preventScroll:true});
    target?.closest(".round, .theme, .question, .content-item")?.scrollIntoView({block:"nearest"});
  });
  on<HTMLButtonElement>("#add-round", "click", () => {
    beforeEdit(); addRound(p); updateStructure("Добавлен раунд"); document.getElementById("round-" + (p.rounds.length - 1))?.scrollIntoView();
  });
  on<HTMLButtonElement>("[data-remove-round]", "click", el => {
    if (confirm("Удалить раунд вместе со всеми его темами и вопросами?")) {
      beforeEdit(); removeRound(p, Number(el.dataset.removeRound)); updateStructure("Раунд удалён");
    }
  });
  on<HTMLButtonElement>("[data-add-theme]", "click", el => {
    beforeEdit(); addTheme(p, Number(el.dataset.addTheme)); updateStructure("Добавлена тема");
  });
  on<HTMLButtonElement>("[data-remove-theme]", "click", el => {
    const [r,t] = indices(el.dataset.removeTheme!);
    if (confirm("Удалить тему вместе со всеми вопросами?")) { beforeEdit(); removeTheme(p.rounds[r], t); updateStructure("Тема удалена"); }
  });
  on<HTMLButtonElement>("[data-add-question]", "click", el => {
    const [r,t] = indices(el.dataset.addQuestion!);
    beforeEdit(); addQuestion(p, r, t); updateStructure("Добавлен вопрос");
  });
  on<HTMLButtonElement>("[data-remove-question]", "click", el => {
    const [r,t,q] = indices(el.dataset.removeQuestion!);
    if (confirm("Удалить этот вопрос?")) { beforeEdit(); removeQuestion(p.rounds[r].themes[t], q); updateStructure("Вопрос удалён"); }
  });
  on<HTMLInputElement>("#packname", "input", el => {
    beforeEdit(el); updatePackageName(p, el.value);
    app.querySelector("h1")!.textContent = p.name || "Пакет без названия";
    changed();
  });
  on<HTMLInputElement>("#publisher", "input", el => { beforeEdit(el); updatePublisher(p, el.value); changed(); });
  on<HTMLInputElement>("[data-round]", "input", el => {
    beforeEdit(el); const i = Number(el.dataset.round); updateRoundName(p.rounds[i], el.value);
    const link = app.querySelector("[data-nav-round='" + i + "']");
    if (link) link.textContent = (i+1) + ". " + el.value;
    changed();
  });
  on<HTMLSelectElement>("[data-round-type]", "change", el => {
    beforeEdit(); updateRoundType(p.rounds[Number(el.dataset.roundType)], el.value); changed();
  });
  on<HTMLInputElement>("[data-theme]", "input", el => {
    beforeEdit(el); const [r,t] = indices(el.dataset.theme!); updateThemeName(p.rounds[r].themes[t], el.value); changed();
  });
  on<HTMLInputElement>("[data-price]", "input", el => { beforeEdit(el); updateQuestion(questionAt(el.dataset.price!), {price:el.value}); changed(); });
  on<HTMLSelectElement>("[data-qtype]", "change", el => { beforeEdit(); changeQuestionType(questionAt(el.dataset.qtype!), el.value); updateStructure("Тип вопроса изменён"); });
  on<HTMLSelectElement>("[data-special-select]", "change",el=>{beforeEdit();const q=questionAt(el.dataset.specialSelect!);if(el.dataset.name==="answerType")changeAnswerType(q,el.value);else writeSimple(q,el.dataset.name!,el.value);updateStructure("Настройки вопроса изменены");});
  on<HTMLInputElement>("[data-special-input]", "input",el=>{beforeEdit(el);writeSimple(questionAt(el.dataset.specialInput!),el.dataset.name!,el.value);changed();});
  on<HTMLInputElement>("[data-special-price]", "input",el=>{beforeEdit(el);writePrice(questionAt(el.dataset.specialPrice!),el.dataset.name! as "minimum"|"maximum"|"step",el.value);changed();});
  on<HTMLInputElement>("[data-special-option]", "input",el=>{beforeEdit(el);updateOption(questionAt(el.dataset.specialOption!),Number(el.dataset.index),el.value);changed();});
  on<HTMLButtonElement>("[data-special-add]", "click",el=>{beforeEdit();addOption(questionAt(el.dataset.specialAdd!));updateStructure("Добавлен вариант");});
  on<HTMLButtonElement>("[data-special-remove]", "click",el=>{beforeEdit();removeOption(questionAt(el.dataset.specialRemove!),Number(el.dataset.index));updateStructure("Вариант удалён");});
  on<HTMLButtonElement>("[data-special-correct]", "click",el=>{beforeEdit();chooseCorrect(questionAt(el.dataset.specialCorrect!),el.dataset.label!);updateStructure("Правильный вариант выбран");});
  on<HTMLTextAreaElement>("[data-text]", "input", el => {
    const question = questionAt(el.dataset.text!);
    beforeEdit(el); updateContent(question, questionContent(question)[Number(el.dataset.index)], el.value); changed();
  });
  on<HTMLButtonElement>("[data-add-text]", "click", el => {
    beforeEdit(); addText(questionAt(el.dataset.addText!)); updateStructure("Добавлен текстовый фрагмент");
  });
  on<HTMLButtonElement>("[data-remove-content]", "click", el => {
    const question = questionAt(el.dataset.removeContent!);
    if (confirm("Удалить этот фрагмент вопроса?")) {
      beforeEdit(); removeContent(question, questionContent(question)[Number(el.dataset.index)]);
      updateStructure("Фрагмент удалён");
    }
  });
  on<HTMLTextAreaElement>("[data-answer]", "input", el => {
    const question = questionAt(el.dataset.answer!);
    beforeEdit(el); updateAnswer(question, questionAnswers(question)[Number(el.dataset.index)], el.value); changed();
  });
  on<HTMLButtonElement>("[data-add-answer]", "click", el => {
    beforeEdit(); addAnswer(questionAt(el.dataset.addAnswer!)); updateStructure("Добавлен вариант ответа");
  });
  on<HTMLButtonElement>("[data-remove-answer]", "click", el => {
    const question = questionAt(el.dataset.removeAnswer!);
    beforeEdit(); removeAnswer(question, questionAnswers(question)[Number(el.dataset.index)]); updateStructure("Вариант ответа удалён");
  });
  on<HTMLInputElement>("[data-media]", "change", el => {
    const file = el.files?.[0]; el.value = ""; if (!file) return;
    const question = questionAt(el.dataset.media!);
    const type = el.dataset.type as MediaType;
    const previous = snapshot(p);
    busy = true; status = "Добавляю вложение…"; render();
    void addMedia(p, question, file, type).then(() => {
      history.record(previous); lastEdit = null; changed("Добавлено: " + file.name);
    })
      .catch(err => statusText(err instanceof Error ? err.message : "Не удалось добавить вложение"))
      .finally(() => { busy = false; render(); });
  });
  on<HTMLButtonElement>("[data-preview]", "click", el => {
    const entry = questionContent(questionAt(el.dataset.preview!))[Number(el.dataset.index)];
    const path = archiveMediaPath(p, entry);
    if (!path) { statusText("Вложение отсутствует в архиве"); return; }
    el.disabled = true;
    void previewMedia(p, path, mimeType(entry)).then(blob => {
      if (!el.isConnected) return;
      const url = URL.createObjectURL(blob);
      previewUrls.push(url);
      const media = document.createElement(entry.type === "image" ? "img" : entry.type === "audio" ? "audio" : "video");
      media.src = url;
      if (media instanceof HTMLImageElement) media.alt = entry.value;
      else media.controls = true;
      media.className = "media-preview";
      el.parentElement!.appendChild(media); el.remove();
    }).catch(error => {
      if (!el.isConnected) return;
      el.disabled = false; statusText(error instanceof Error ? error.message : "Не удалось просмотреть вложение");
    });
  });
  on<HTMLButtonElement>("#undo", "click", () => travel("undo"));
  on<HTMLButtonElement>("#redo", "click", () => travel("redo"));
  on<HTMLButtonElement>("#check", "click", () => {
    checks = inspectPackage(p);
    render(); document.getElementById("checks")?.focus();
  });
  on<HTMLButtonElement>("[data-check-question]", "click", el => {
    document.getElementById("q-" + el.dataset.checkQuestion)?.querySelector("input")?.focus();
  });
  on<HTMLButtonElement>("#save", "click", () => {
    const issues = inspectPackage(p);
    const invalid = issues.find(issue => issue.severity === "error");
    if (invalid) {
      checks = issues; status = invalid.label; render();
      if (invalid.question) document.getElementById("q-" + invalid.question)?.querySelector("input")?.focus();
      return;
    }
    const warnings = issues.filter(issue => issue.severity === "warning").length;
    if (warnings && !confirm("Проверка нашла предупреждения (" + warnings + "). Всё равно скачать пакет?")) {
      checks = issues; render(); document.getElementById("checks")?.focus(); return;
    }
    busy = true; status = "Собираю пакет…"; render();
    void exportSiq(p).then(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = (p.name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, "_") || "sigame-pack") + ".siq";
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      dirty = false; removeDraft(); status = "Пакет экспортирован";
    }).catch(err => { status = err instanceof Error ? err.message : "Не удалось экспортировать пакет"; })
      .finally(() => { busy = false; render(); });
  });
}
function mimeType(entry: ContentEntry): string {
  const ext = entry.value.split(".").pop()?.toLowerCase() || "";
  const mimes: Record<string, string> = { jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", gif:"image/gif", webp:"image/webp", bmp:"image/bmp",
    mp3:"audio/mpeg", wav:"audio/wav", ogg:"audio/ogg", m4a:"audio/mp4", aac:"audio/aac", flac:"audio/flac", mp4:"video/mp4", webm:"video/webm", mov:"video/quicktime" };
  return mimes[ext] || "application/octet-stream";
}
function orderControls(kind: string, key: string, index: number, length: number, noun: string, copy = true): string {
  const button = (action: string, text: string, label: string, disabled = false) =>
    `<button class="secondary mini order-button" data-structure="${kind}" data-key="${key}" data-action="${action}" aria-label="${label} ${noun}" title="${label} ${noun}" ${disabled?"disabled":""}>${text}</button>`;
  return `<div class="order-controls" role="group" aria-label="Порядок: ${noun}">${button("up","↑","Выше:",index===0)}${button("down","↓","Ниже:",index===length-1)}${copy?button("copy","Копия","Копировать:"):""}</div>`;
}
function contentMarkup(p: PackageView, key: string, entry: ContentEntry, i: number, size: number): string {
  const label = mediaLabels[entry.type] || entry.type;
  const path = archiveMediaPath(p, entry);
  return `<div class="content-item"><div class="item-head"><span>${esc(label)}</span>${orderControls("content",key+":"+i,i,size,"фрагмент "+(i+1),false)}<button class="danger subtle" data-remove-content="${key}" data-index="${i}">Удалить фрагмент</button></div>
    ${entry.editable ? `<textarea aria-label="Текст вопроса" data-text="${key}" data-index="${i}">
${esc(entry.value)}</textarea>`
      : `<div class="media-name">${esc(entry.value || "(пусто)")}</div>${path ? `<button class="secondary mini" data-preview="${key}" data-index="${i}">Просмотр</button>` : `<div class="muted small">${entry.reference ? "Вложение не найдено или формат не поддерживается" : "Исходный фрагмент сохранён без изменений"}</div>`}`}</div>`;
}
function checksMarkup(): string {
  if (checks === null) return "";
  return `<section class="checks" id="checks" tabindex="-1" aria-label="Проверка пакета"><h2>Проверка пакета</h2>
  ${checks.length === 0 ? "<p>Замечаний нет.</p>" : `<ul>${checks.slice(0,30).map(issue=>`<li><strong>${issue.severity === "error" ? "Ошибка:" : "Внимание:"}</strong> ${esc(issue.label)} ${issue.question ? `<button class="secondary mini" data-check-question="${issue.question}">К вопросу</button>`:""}</li>`).join("")}</ul>${checks.length > 30 ? `<p>И ещё ${checks.length - 30}.</p>` : ""}`}</section>`;
}
function render(): void {
  clearPreviews();
  if (!current) {
    const draft = pendingDraft ? `<section class="recover"><h2>Есть несохранённый черновик</h2><p>${esc(pendingDraft.name || "Пакет без названия")}</p><div class="actions"><button id="recover" class="primary">Восстановить</button><button id="discard-draft" class="secondary">Удалить черновик</button></div></section>` : "";
    app.innerHTML = `<main class="welcome"><div class="brand">SiGame <span>Studio</span></div><p class="muted">Редактор пакетов для SIGame</p><div class="actions"><button class="primary" id="new">Создать пакет</button>${filePicker("Открыть .siq")}</div><p class="status" role="status">${esc(status)}</p>${draft}<p class="hint">Файлы остаются в твоём браузере. Ничего не отправляется на сервер.</p></main>`;
  } else {
    const p = current;
    const themesCount = p.rounds.reduce((sum,r) => sum+r.themes.length,0);
    const questionsCount = p.rounds.reduce((sum,r) => sum+r.themes.reduce((s,t)=>s+t.questions.length,0),0);
    app.innerHTML = `<header><div class="brand small">SiGame <span>Studio</span></div><div class="actions"><button class="secondary" id="new">Новый</button>${filePicker("Открыть") }<div class="history-actions"><button class="secondary mini" id="undo" aria-label="Отменить" title="Отменить (Ctrl+Z)">↶</button><button class="secondary mini" id="redo" aria-label="Вернуть" title="Вернуть (Ctrl+Shift+Z)">↷</button></div><button class="secondary" id="check">Проверить</button><button class="primary" id="save">Скачать .siq</button></div></header>
    <main class="layout"><aside class="sidebar"><div class="sidebar-inner"><div class="eyebrow">ПАКЕТ · ${esc(p.version || "—")}</div><label class="sidebar-label">Название<input class="packname" id="packname" value="${esc(p.name)}"></label><label class="sidebar-label">Издатель<input class="packname" id="publisher" value="${esc(p.publisher)}"></label>
    <div class="meta">Раунды: ${p.rounds.length} · Темы: ${themesCount}<br>Вопросы: ${questionsCount}</div><p id="dirty" class="dirty">${dirty ? "● Не сохранено" : "✓ Без изменений"}</p><p class="status" role="status">${esc(status)}</p><p class="muted small" id="recovery-status">${esc(recoveryStatus)}</p>
    <button class="add-button" id="add-round">＋ Добавить раунд</button><nav aria-label="Раунды">${p.rounds.map((r,i)=>`<a href="#round-${i}" data-nav-round="${i}">${i+1}. ${esc(r.name)}</a>`).join("")}</nav></div></aside>
    <section class="content"><div class="section-head"><div class="eyebrow">СОДЕРЖИМОЕ</div><h1>${esc(p.name || "Пакет без названия")}</h1></div>${checksMarkup()}
    ${p.rounds.map((r,ri)=>{
      const rt = r.element.getAttribute("type") || "standard";
      return `<article class="round" id="round-${ri}"><div class="round-title"><span>Раунд ${ri+1}</span><input data-round="${ri}" value="${esc(r.name)}" aria-label="Название раунда"><select aria-label="Тип раунда" data-round-type="${ri}">${!["standard","final"].includes(rt)?`<option selected disabled>${esc(rt)}</option>`:""}<option value="standard" ${rt==="standard"?"selected":""}>Обычный</option><option value="final" ${rt==="final"?"selected":""}>Финальный</option></select>${orderControls("round",String(ri),ri,p.rounds.length,"раунд "+(ri+1))}<button class="danger" data-remove-round="${ri}">Удалить раунд</button></div>
      ${r.themes.map((t,ti)=>`<div class="theme"><div class="theme-heading"><input class="theme-name" data-theme="${ri}:${ti}" value="${esc(t.name)}" aria-label="Название темы">${orderControls("theme",ri+":"+ti,ti,r.themes.length,"тема "+(ti+1))}<button class="danger subtle" data-remove-theme="${ri}:${ti}">Удалить тему</button></div><div class="questions">
      ${t.questions.map((q,qi)=>{
        const key = ri+":"+ti+":"+qi;
        const ct = questionType(q), entries = questionContent(q);
        return `<div class="question" id="q-${key}"><div class="question-side"><label class="price-edit">Баллы<input type="number" step="1" min="-1" max="2147483647" required data-price="${key}" value="${esc(q.price)}" aria-label="Стоимость вопроса"></label><span class="question-index">№${qi+1}</span></div>
        <div class="qfields">${orderControls("question",key,qi,t.questions.length,"вопрос "+(qi+1))}<div class="item-head"><span>Тип вопроса</span>${canEditType(q) ? `<select aria-label="Тип вопроса" data-qtype="${key}">${Object.entries(modernTypes).map(([v,l])=>`<option value="${v}" ${ct===v?"selected":""}>${l}</option>`).join("")}</select>` : `<span class="muted">${esc(ct || "Исходный тип")} · сохранён</span>`}</div>
        ${specialMarkup(q,key)}<div class="field-title">Вопрос</div>${entries.map((entry,i)=>contentMarkup(p,key,entry,i,entries.length)).join("") || `<div class="empty">Нет доступных фрагментов текста.</div>`}
        ${canAddContent(q)?`<div class="inline-actions"><button class="secondary mini" data-add-text="${key}">＋ Текст</button>${Object.keys(accepts).map(type=>`<label class="secondary mini filepick">＋ ${mediaLabels[type]}<input aria-label="Добавить ${mediaLabels[type]}" type="file" data-media="${key}" data-type="${type}" accept="${accepts[type as MediaType]}"></label>`).join("")}</div>`:`<div class="muted small">Нестандартные параметры сохранены.</div>`}
        <div class="field-title">Правильные ответы</div>${questionAnswers(q).map((a,i)=>`<div class="answer-row"><textarea rows="1" data-answer="${key}" data-index="${i}" aria-label="Правильный ответ ${i+1}" ${a.children.length?"readonly":""}>
${esc(a.textContent ?? "")}</textarea><button class="danger subtle" data-remove-answer="${key}" data-index="${i}" aria-label="Удалить ответ ${i+1}">×</button></div>`).join("")}
        <div class="inline-actions"><button class="secondary mini" data-add-answer="${key}">＋ Вариант ответа</button><button class="danger subtle remove-question" data-remove-question="${key}">Удалить вопрос</button></div></div></div>`;
      }).join("") || '<div class="empty">В этой теме пока нет вопросов.</div>'}</div><button class="add-button small-add" data-add-question="${ri}:${ti}">＋ Добавить вопрос</button></div>`).join("") || '<div class="empty">В этом раунде пока нет тем.</div>'}<button class="add-button" data-add-theme="${ri}">＋ Добавить тему</button></article>`;
    }).join("") || '<div class="empty large">В пакете пока нет раундов. Добавь раунд.</div>'}
    </section></main>`;
    bindEditor(p); updateHistoryButtons();
  }
  bindFile();
  if (busy) app.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement | HTMLSelectElement>("input,button,textarea,select").forEach(el => el.disabled = true);
}
app.addEventListener("focusout", () => { lastEdit = null; });
document.addEventListener("keydown", event => {
  if (!current || busy || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.key.toLowerCase() === "s") {
    event.preventDefault(); app.querySelector<HTMLButtonElement>("#save")?.click(); return;
  }
  if (event.target instanceof HTMLElement && (event.target.matches("input,textarea,select") || event.target.isContentEditable)) return;
  const key = event.key.toLowerCase();
  if (key === "z" || key === "y") {
    event.preventDefault(); travel(key === "y" || event.shiftKey ? "redo" : "undo");
  }
});
render();
if (globalThis.indexedDB) void draftInfo().then(draft => {
  if (!current && !busy && draft) { pendingDraft = draft; render(); }
}).catch(() => {});
