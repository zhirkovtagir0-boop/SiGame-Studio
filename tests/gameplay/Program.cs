using SIEngine.Core;
using SIPackages;
using SIPackages.Core;

static void Require(bool ok, string detail) { if (!ok) throw new InvalidDataException(detail); }
static void Has(Observer o, string e) => Require(o.Events.Contains(e), "Expected " + e + " in " + string.Join(", ", o.Events));
if (args.Length != 1) throw new ArgumentException("Expected browser-exported special SIQ");
var workspace = Directory.CreateTempSubdirectory("sigame-engine-");
try
{
    using var doc = await SIDocument.ExtractToFolderAndLoadAsync(Path.GetFullPath(args[0]), Path.Combine(workspace.FullName,"package"), 268435456);
    var questions = doc.Package.Rounds[0].Themes[0].Questions;
    var types = new[] { "secret","stake","secretPublicPrice","secretNoQuestion","forAll","stakeAll","noRisk" };
    Require(questions.Count == types.Length, "Wrong question count");
    for (var i=0; i<types.Length; i++)
    {
        var q = questions[i];
        Require(q.TypeName == types[i], "Wrong type");
        var o = new Observer();
        var e = new QuestionEngine(q, new QuestionEngineOptions { DefaultTypeName = QuestionTypes.Simple, PlaySpecials=true, FalseStarts=FalseStartMode.Disabled, ShowSimpleRightAnswers=true }, o);
        var count=0;
        while(e.PlayNext()) Require(++count < 100,"Engine stalled");
        Require(!e.UnsupportedQuestion && !e.CanNext, "Engine did not finish " + q.TypeName);
        Console.WriteLine(q.TypeName + ": " + string.Join(", ",o.Events));
        switch(q.TypeName)
        {
            case "secret":
                Has(o,"numeric:5"); Has(o,"answerer:byCurrent:any:"); Has(o,"theme:Special theme"); Has(o,"announce:100:500:100"); Has(o,"price:select:100:500:100"); Has(o,"ask:direct:17:"); break;
            case "stake": Has(o,"answerer:stake:highest:visible"); break;
            case "secretPublicPrice":
                Has(o,"theme:Public theme");
                Require(o.Events.FindIndex(x=>x.StartsWith("announce:")) < o.Events.FindIndex(x=>x.StartsWith("answerer:")) && o.Events.Any(x=>x.StartsWith("announce:")), "Public price must precede recipient selection"); break;
            case "secretNoQuestion": Has(o,"accept"); Require(!o.Events.Any(x=>x.StartsWith("ask:")||x=="content"),"Gift asked a question"); break;
            case "forAll": Has(o,"answerer:all::"); Has(o,"options:A=Alpha,B=Beta"); Has(o,"ask:direct:20:firstCorrect"); Has(o,"right:B"); break;
            case "stakeAll": Has(o,"answerer:stake:allPossible:hidden"); break;
            case "noRisk": Has(o,"answerer:current::"); Has(o,"price:multiply:"); break;
        }
    }
    Console.WriteLine("Official SIEngine.Core executed all seven browser-exported question scripts.");
}
finally { workspace.Delete(true); }

sealed class Observer : IQuestionEnginePlayHandler
{
    public List<string> Events {get;} = new();
    bool Log(string e) { Events.Add(e); return false; }
    static string Range(NumberSet? n) => n is null ? "" : $"{n.Minimum}:{n.Maximum}:{n.Step}";
    public void OnQuestionStart(bool buttonsRequired,ICollection<string> rightAnswers,Action skipQuestionCallback)=>Log("start");
    public bool OnAnswerOptions(AnswerOption[] answerOptions,IReadOnlyList<ContentItem[]> screenContentSequence)=>Log("options:"+string.Join(",",answerOptions.Select(o=>$"{o.Label}={o.Content.Value}")));
    public bool OnNumericAnswerType(int deviation)=>Log("numeric:"+deviation);
    public bool OnPointAnswerType(double deviation)=>Log("point:"+deviation);
    public bool OnClientAnswerType()=>Log("client");
    public void OnQuestionContent(IReadOnlyCollection<ContentItem> content,bool isLast)=>Log("content");
    public void OnAskAnswer(string mode,int duration)=>OnAskAnswer(mode,duration,null);
    public void OnAskAnswer(string mode,int duration,string? completionMode)=>Log($"ask:{mode}:{duration}:{completionMode}");
    public bool OnButtonPressStart()=>Log("buttons");
    public bool OnSetAnswerer(string mode,string? select,string? stakeVisibility)=>Log($"answerer:{mode}:{select}:{stakeVisibility}");
    public bool OnAnnouncePrice(NumberSet availableRange)=>Log("announce:"+Range(availableRange));
    public bool OnSetPrice(string mode,NumberSet? availableRange)=>Log($"price:{mode}:{Range(availableRange)}");
    public bool OnSetTheme(string themeName)=>Log("theme:"+themeName);
    public bool OnAccept()=>Log("accept");
    public bool OnRightAnswer()=>Log("right");
    public void OnContentStart(IReadOnlyList<ContentItem> contentItems,Action<int> moveToContentCallback)=>Log("contentStart");
    public void OnSimpleRightAnswerStart()=>Log("simpleRight");
    public bool OnRightAnswerOption(string rightOptionLabel)=>Log("right:"+rightOptionLabel);
    public bool OnRightAnswerPoint(string rightAnswer)=>Log("pointRight:"+rightAnswer);
    public void OnAnswerStart()=>Log("answerStart");
}

