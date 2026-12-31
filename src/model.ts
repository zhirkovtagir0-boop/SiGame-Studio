import type JSZip from "jszip";

export interface QuestionView {
  element: Element;
  price: string;
  text: string;
  answer: string;
}
export interface ThemeView { element: Element; name: string; questions: QuestionView[]; }
export interface RoundView { element: Element; name: string; themes: ThemeView[]; }
export interface PackageView {
  document: XMLDocument;
  root: Element;
  archive: JSZip;
  contentPath: string;
  name: string;
  publisher: string;
  version: string;
  rounds: RoundView[];
}
