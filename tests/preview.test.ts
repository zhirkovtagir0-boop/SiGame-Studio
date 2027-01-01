// @vitest-environment jsdom
import { expect, it } from "vitest";
import JSZip from "jszip";
import { answerContent, parseDocument, questionContent, serializePackage } from "../src/siq";
import { previewAnswers, previewQuestions } from "../src/preview";

function parse(question: string, version="5") {
  return parseDocument('<package version="'+version+'" xmlns="urn:siq"><rounds><round name="Empty"><themes/></round><round name="R"><themes><theme name="Empty"><questions/></theme><theme name="T"><questions>'+question+'</questions></theme></themes></round></rounds></package>',new JSZip(),"content.xml");
}
it("lists only real questions and reads supported ordered SIQ5 question/answer content without changing XML",()=>{
  const pkg=parse('<question price="100"><params><param name="question" type="content"><item type="text">one</item><item type="image" isRef="True">p.png</item></param><param name="answer" type="content"><item type="text">explanation</item><item type="image" isRef="True">reveal.png</item></param><param name="answerType" type="simple">select</param><param name="answerOptions" type="group"><param name="A" type="content"><item type="text">Alpha</item></param></param></params><right><answer>A</answer><answer>alternate</answer></right></question>');
  const before=serializePackage(pkg);
  const items=previewQuestions(pkg);
  expect(items.map(x=>[x.key,x.round,x.theme])).toEqual([["1:1:0","R","T"]]);
  const q=items[0].question;
  expect(questionContent(q).map(x=>x.value)).toEqual(["one","p.png"]);
  expect(answerContent(q).entries.map(x=>[x.value,x.editable,x.reference])).toEqual([["explanation",false,false],["reveal.png",false,true]]);
  expect(previewAnswers(q)).toEqual(["A — Alpha","alternate"]);
  expect(serializePackage(pkg)).toBe(before);
});
it("reads legacy reveal only after the first marker, matching the native conversion",()=>{
  const pkg=parse('<question price="100"><scenario><atom>clue</atom><atom type="marker"/><atom>explanation</atom><atom type="voice">@p.wav</atom><atom type="marker"/><atom>extra</atom></scenario><right><answer>yes</answer></right></question>',"4");
  const q=previewQuestions(pkg)[0].question;
  expect(questionContent(q).map(x=>x.value)).toEqual(["clue"]);
  expect(answerContent(q).entries.map(x=>[x.type,x.value,x.reference])).toEqual([["text","explanation",false],["audio","p.wav",true],["text","extra",false]]);
});
it("does not interpret unknown or duplicate answer parameters and retains unknown children",()=>{
  for(const param of ['<param name="answer" type="custom"><item>hidden</item></param>','<param name="answer" type="content"/><param name="answer" type="content"/>','<param name="answer" type="content" ref="external"/>']){
    const pkg=parse('<question price="100"><params>'+param+'</params><right><answer>yes</answer></right></question>');
    expect(answerContent(previewQuestions(pkg)[0].question)).toEqual({entries:[],unsupported:true});
  }
  const pkg=parse('<question><params><param name="answer" type="content"><item>supported</item><extra>opaque</extra></param></params></question>');
  expect(answerContent(previewQuestions(pkg)[0].question).unsupported).toBe(true);
  expect(serializePackage(pkg)).toContain("<extra>opaque</extra>");
});
