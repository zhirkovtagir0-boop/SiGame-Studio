import type { PackageView, QuestionView } from "./model";
import type { ContentEntry } from "./siq";
import { answerContent, archiveMediaPath, modernTypes, previewMedia, questionAnswers, questionContent, questionType } from "./siq";
import { mediaMimeType } from "./media";
import { readOptions, readSimple } from "./special";

export interface PreviewQuestion {
  key: string;
  round: string;
  theme: string;
  question: QuestionView;
}
/** Flatten only existing questions, skipping empty rounds/themes. */
export function previewQuestions(pkg: PackageView): PreviewQuestion[] {
  return pkg.rounds.flatMap((r,ri)=>r.themes.flatMap((t,ti)=>t.questions.map((question,qi)=>({
    key: [ri,ti,qi].join(":"), round: r.name, theme: t.name, question
  }))));
}
export function previewAnswers(q: QuestionView): string[] {
  const options = readSimple(q,"answerType").value === "select" ? readOptions(q).options : [];
  return questionAnswers(q).map(a => {
    const answer=a.textContent ?? "";
    const matching=options.filter(o=>o.label===answer && o.editable);
    return matching.length===1 ? answer+" — "+matching[0].value : answer;
  });
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const el=document.createElement(tag);
  if (text !== undefined) el.textContent=text;
  if (className) el.className=className;
  return el;
}
function button(text: string, label?: string): HTMLButtonElement {
  const el=node("button",text,"secondary mini");
  el.type="button";
  if (label) el.setAttribute("aria-label",label);
  return el;
}
const labels: Record<string,string> = {image:"Картинка",audio:"Аудио",video:"Видео",text:"Текст",say:"Реплика"};
/** A standalone dialog; no XML changes, no history entries, no remote URLs.
 * Each object URL is owned by a media element and revoked on hide/navigation/close.
 */
export function openQuestionPreview(pkg: PackageView, key: string, trigger: HTMLElement): void {
  if (document.querySelector("dialog.question-preview[open]")) return;
  const questions=previewQuestions(pkg);
  let index=questions.findIndex(q=>q.key===key);
  if(index<0) return;
  const dialog=node("dialog",undefined,"question-preview");
  dialog.setAttribute("aria-labelledby","question-preview-title");
  const heading=node("h2","Предпросмотр вопроса"); heading.id="question-preview-title";
  const close=button("Закрыть","Закрыть предпросмотр");
  const head=node("div",undefined,"preview-head"); head.append(heading,close);
  const meta=node("p",undefined,"muted preview-meta"); meta.setAttribute("aria-live","polite");
  const details=node("p",undefined,"preview-type");
  const clue=node("section",undefined,"preview-clue"); clue.setAttribute("aria-label","Содержание вопроса");
  const answer=node("section",undefined,"preview-answer"); answer.setAttribute("aria-label","Правильный ответ"); answer.id="preview-answer"; answer.hidden=true;
  const toggle=button("Показать ответ");
  toggle.setAttribute("aria-controls",answer.id); toggle.setAttribute("aria-expanded","false");
  const prev=button("← Предыдущий","Предыдущий вопрос"), next=button("Следующий →","Следующий вопрос");
  const foot=node("div",undefined,"preview-foot"); foot.append(prev,toggle,next);
  const disclaimer=node("p","Предпросмотр порядка содержимого и ответов, а не симуляция правил игры. Внешние ссылки не открываются, аудио и видео не запускаются автоматически.","muted small");
  const body=node("div",undefined,"preview-body"); body.append(meta,details,clue,answer,disclaimer);
  dialog.append(head,body,foot);
  const mediaUrls=new Map<HTMLElement,string>();
  function clearRegion(region: HTMLElement): void {
    for(const [element,url] of mediaUrls) if(region.contains(element)) {
      if(element instanceof HTMLMediaElement) { element.pause(); element.removeAttribute("src"); }
      else element.removeAttribute("src");
      URL.revokeObjectURL(url);
      mediaUrls.delete(element);
    }
    region.replaceChildren();
  }
  function content(region: HTMLElement, entries: ContentEntry[]): void {
    const list=node("ol",undefined,"preview-fragments");
    for(const entry of entries) {
      const row=node("li",undefined,"preview-fragment");
      row.append(node("span",labels[entry.type] ?? "Нестандартный тип: "+entry.type,"preview-fragment-label"));
      const path=archiveMediaPath(pkg,entry);
      if(path) {
        row.append(node("div",entry.value,"media-name"));
        const load=button("Загрузить из пакета","Загрузить "+(labels[entry.type] ?? entry.type)+": "+entry.value);
        row.append(load);
        load.addEventListener("click",async()=>{
          load.disabled=true;
          try {
            const blob=await previewMedia(pkg,path,mediaMimeType(entry));
            // User might have closed the dialog or changed question while loading.
            if(!dialog.open || !load.isConnected || !row.isConnected) return;
            const media=node(entry.type==="image"?"img":entry.type==="audio"?"audio":"video",undefined,"media-preview");
            if(media instanceof HTMLImageElement) media.alt=entry.value;
            else {media.controls=true;media.preload="metadata";media.autoplay=false;}
            const url=URL.createObjectURL(blob);
            mediaUrls.set(media,url);
            media.addEventListener("error",()=>{
              if(!media.isConnected) return;
              row.append(node("p","Браузер не смог воспроизвести это вложение.","muted small"));
            },{once:true});
            media.src=url;
            load.replaceWith(media);
          } catch {
            if(!load.isConnected) return;
            load.disabled=false;
            row.append(node("p","Не удалось прочитать вложение.","muted small"));
          }
        });
      } else {
        row.append(node("div",entry.value || "(пусто)","preview-text"));
        if(entry.reference) row.append(node("p","Вложение отсутствует или тип не поддерживается.","muted small"));
        else if(!["text","say"].includes(entry.type)) row.append(node("p","Ссылка/нестандартный фрагмент не открывается в предпросмотре.","muted small"));
      }
      list.append(row);
    }
    if(entries.length) region.append(list);
    else region.append(node("p","Нет доступных фрагментов.","muted"));
  }
  function hideAnswer(): void {
    clearRegion(answer); answer.hidden=true;
    toggle.textContent="Показать ответ"; toggle.setAttribute("aria-expanded","false");
  }
  function render(): void {
    const item=questions[index], q=item.question;
    clearRegion(clue); hideAnswer();
    meta.textContent=(index+1)+" / "+questions.length+" · "+item.round+" / "+item.theme;
    const type=questionType(q);
    details.textContent=(Object.hasOwn(modernTypes,type)?modernTypes[type]:type)+" · "+(q.price || "—")+" баллов";
    content(clue,questionContent(q));
    if(readSimple(q,"answerType").value==="select") {
      const options=readOptions(q).options;
      if(options.length) {
        clue.append(node("h3","Варианты ответа"));
        const list=node("ul",undefined,"preview-options");
        for(const o of options) list.append(node("li",o.label+" — "+(o.editable?o.value:"Нестандартный вариант")));
        clue.append(list);
      }
    }
    prev.disabled=index===0; next.disabled=index===questions.length-1;
    body.scrollTop=0;
  }
  toggle.addEventListener("click",()=>{
    if(!answer.hidden) {hideAnswer();return;}
    const q=questions[index].question, values=previewAnswers(q);
    answer.append(node("h3","Правильные ответы"));
    if(values.length) {
      const list=node("ul");
      values.forEach(value=>list.append(node("li",value || "(пусто)","preview-text")));
      answer.append(list);
    } else answer.append(node("p","Нет правильного ответа.","muted"));
    const reveal=answerContent(q);
    if(reveal.entries.length) {answer.append(node("h3","Материалы ответа"));content(answer,reveal.entries);}
    if(reveal.unsupported) answer.append(node("p","Нестандартные материалы ответа сохранены, но не отображаются.","muted"));
    answer.hidden=false;toggle.textContent="Скрыть ответ";toggle.setAttribute("aria-expanded","true");
    answer.scrollIntoView({block:"nearest"});
  });
  function navigate(step: -1|1): void {
    if(index+step<0 || index+step>=questions.length) return;
    index+=step;render();
    if((step===-1?prev:next).disabled) toggle.focus();
  }
  prev.addEventListener("click",()=>navigate(-1)); next.addEventListener("click",()=>navigate(1));
  close.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>{
    clearRegion(clue);clearRegion(answer);dialog.remove();
    if(trigger.isConnected) trigger.focus({preventScroll:true});
  },{once:true});
  render();document.body.append(dialog);dialog.showModal();close.focus();
}
