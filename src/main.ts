import "./style.css";
import { importSiq, exportSiq, updatePackageName, updateRoundName, updateThemeName, updateQuestion } from "./siq";
import type { PackageView } from "./model";

const app = document.querySelector<HTMLDivElement>("#app")!;
let current: PackageView | null = null;
let status = "Открой .siq-файл, чтобы начать";
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!));

function bindFile(): void {
  document.querySelector<HTMLInputElement>("#file")?.addEventListener("change", async e => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    status = `Открываю ${file.name}…`; render();
    try { current = await importSiq(file); status = `Загружен: ${file.name}`; render(); }
    catch (err) { current = null; status = err instanceof Error ? err.message : "Не удалось открыть пакет"; render(); }
  });
}
function render(): void {
  if (!current) {
    app.innerHTML = `<main class="welcome"><div class="brand">SiGame <span>Studio</span></div><p class="muted">Простой конструктор пакетов для SIGame</p><label class="primary filepick">Открыть пакет .siq<input id="file" type="file" accept=".siq,.zip"></label><p class="status">${esc(status)}</p><div class="hint">Можно начать с твоего «Мой первый пак.siq»</div></main>`;
    bindFile(); return;
  }
  const p = current;
  app.innerHTML = `<header><div class="brand small">SiGame <span>Studio</span></div><div class="actions"><label class="secondary filepick">Открыть другой<input id="file" type="file" accept=".siq,.zip"></label><button class="primary" id="save">Скачать .siq</button></div></header>
  <main class="layout"><aside class="sidebar"><div class="eyebrow">ТВОЙ ПАКЕТ</div><input class="packname" id="packname" value="${esc(p.name)}"><div class="meta">SIQ ${esc(p.version || "—")} · ${p.rounds.length} раунд(ов)</div><div class="status">${esc(status)}</div></aside>
  <section class="content"><div class="section-head"><div><div class="eyebrow">СОДЕРЖИМОЕ</div><h1>${esc(p.name)}</h1></div></div>
  ${p.rounds.map((r,ri)=>`<article class="round"><div class="round-title"><span>Раунд ${ri+1}</span><input data-round="${ri}" value="${esc(r.name)}" aria-label="Название раунда"></div>
  ${r.themes.map((t,ti)=>`<div class="theme"><input class="theme-name" data-theme="${ri}:${ti}" value="${esc(t.name)}" aria-label="Название темы"><div class="questions">${t.questions.map((q,qi)=>`<div class="question"><label class="price-edit">Баллы<input data-price="${ri}:${ti}:${qi}" value="${esc(q.price)}" aria-label="Стоимость вопроса"></label><div class="qfields"><label>Вопрос<textarea data-qtext="${ri}:${ti}:${qi}">${esc(q.text)}</textarea></label><label>Правильный ответ<input data-answer="${ri}:${ti}:${qi}" value="${esc(q.answer)}"></label></div></div>`).join("") || `<div class="empty">В этой теме пока нет вопросов.</div>`}</div></div>`).join("") || `<div class="empty">В этом раунде пока нет тем.</div>`}</article>`).join("") || `<div class="empty large">В пакете пока нет раундов.</div>`}
  </section></main>`;
  bindFile();
  document.querySelector<HTMLInputElement>("#packname")!.addEventListener("change", e => { updatePackageName(p, (e.target as HTMLInputElement).value); render(); });
  document.querySelectorAll<HTMLInputElement>("[data-round]").forEach(el => el.addEventListener("change", () => updateRoundName(p.rounds[Number(el.dataset.round)], el.value)));
  document.querySelectorAll<HTMLInputElement>("[data-theme]").forEach(el => el.addEventListener("change", () => { const [r,t] = el.dataset.theme!.split(":").map(Number); updateThemeName(p.rounds[r].themes[t], el.value); }));
  document.querySelectorAll<HTMLInputElement>("[data-price]").forEach(el => el.addEventListener("change", () => { const [r,t,q] = el.dataset.price!.split(":").map(Number); updateQuestion(p.rounds[r].themes[t].questions[q], {price:el.value}); }));
  document.querySelectorAll<HTMLTextAreaElement>("[data-qtext]").forEach(el => el.addEventListener("change", () => { const [r,t,q] = el.dataset.qtext!.split(":").map(Number); updateQuestion(p.rounds[r].themes[t].questions[q], {text:el.value}); }));
  document.querySelectorAll<HTMLInputElement>("[data-answer]").forEach(el => el.addEventListener("change", () => { const [r,t,q] = el.dataset.answer!.split(":").map(Number); updateQuestion(p.rounds[r].themes[t].questions[q], {answer:el.value}); }));
  document.querySelector<HTMLButtonElement>("#save")!.addEventListener("click", async () => {
    try {
      const blob = await exportSiq(p); const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = (p.name.trim() || "sigame-pack") + ".siq"; a.click();
      URL.revokeObjectURL(url); status = "Пакет экспортирован"; render();
    } catch (err) { status = err instanceof Error ? err.message : "Не удалось экспортировать пакет"; render(); }
  });
}
render();