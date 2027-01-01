import { checkSpecial } from "./special";
import type { PackageView } from "./model";
import { archiveMediaPath, canEditType, questionAnswers, questionContent, questionType } from "./siq";

export interface Issue { severity: "error" | "warning"; label: string; question?: string }

export function inspectPackage(pkg: PackageView): Issue[] {
  const issues: Issue[] = [];
  if (pkg.contentPath !== "content.xml") issues.push({severity:"warning", label:"Файл content.xml находится не в корне архива или назван нестандартно. Такой пакет может не открыться в SIGame."});
  if (!pkg.root.getAttribute("name")?.trim()) issues.push({severity:"warning", label:"У пакета нет названия."});
  if (!pkg.rounds.length) issues.push({severity:"warning", label:"В пакете нет раундов."});
  pkg.rounds.forEach((round, ri) => {
    if (!round.name.trim()) issues.push({severity:"warning", label:`Раунд ${ri+1}: нет названия.`});
    if (!round.themes.length) issues.push({severity:"warning", label:`Раунд ${ri+1}: нет тем.`});
    round.themes.forEach((theme, ti) => {
      const prefix = `Раунд ${ri+1}, тема ${ti+1}`;
      if (!theme.name.trim()) issues.push({severity:"warning", label:`${prefix}: нет названия.`});
      if (!theme.questions.length) issues.push({severity:"warning", label:`${prefix}: нет вопросов.`});
      theme.questions.forEach((q, qi) => {
        const question = `${ri}:${ti}:${qi}`, where = `${prefix}, вопрос ${qi+1}`;
        const price = q.price.trim();
        if (!/^[+-]?\d+$/.test(price) || Number(price) < -1 || Number(price) > 2147483647) {
          issues.push({severity:"error", label:`${where}: цена должна быть целым числом от -1 до 2147483647.`, question});
        }
        if (Number(price) === -1) return; // SIGame reserves -1 for an empty question slot.
        const content = questionContent(q);
        const type = questionType(q);
        for (const label of checkSpecial(q)) issues.push({severity:"error", label:`${where}: ${label}`, question});
        if (!content.some(entry => entry.value.trim()) && (canEditType(q) && type !== "secretNoQuestion"))
          issues.push({severity:"warning", label:`${where}: нет текста или медиа.`, question});
        if (!questionAnswers(q).some(a=>a.textContent?.trim()) && (canEditType(q) && type !== "secretNoQuestion"))
          issues.push({severity:"warning", label:`${where}: нет правильного ответа.`, question});
        content.forEach(entry => {
          if (entry.reference && ["image","audio","video"].includes(entry.type) && !archiveMediaPath(pkg, entry))
            issues.push({severity:"warning", label:`${where}: не найдено вложение «${entry.value}».`, question});
        });
      });
    });
  });
  return issues;
}
