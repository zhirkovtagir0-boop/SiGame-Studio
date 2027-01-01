using SIPackages;

static void Require(bool condition, string message)
{
    if (!condition) throw new InvalidDataException(message);
}

if (args.Length != 5)
    throw new ArgumentException("Expected paths to Studio's export, the upstream sample, its edited export, the structural edit export, and the preview export.");

var workspace = Directory.CreateTempSubdirectory("sigame-check-");
try
{
    Task<SIDocument> Read(int index) => SIDocument.ExtractToFolderAndLoadAsync(
        Path.GetFullPath(args[index]), Path.Combine(workspace.FullName, index.ToString()), 268_435_456);

    using var created = await Read(0);
    Require(created.Package.Name == "Тест <&>", "New package name did not survive native load.");
    Require(created.Package.Rounds.Count == 2, "Native reader did not find both rounds.");
    Require(created.Package.Rounds[1].Type == "final", "Native reader did not find the final round.");
    var newQuestion = created.Package.Rounds[0].Themes[0].Questions[0];
    Require(newQuestion.TypeName == "stake", "Native reader did not read the stake question type.");
    Require(newQuestion.Right.SequenceEqual(new[]{"Пиксель", "Точка; вариант"}), "Native reader did not preserve both answers.");
    var contents = newQuestion.Parameters["question"].ContentValue ?? throw new InvalidDataException("Missing question content.");
    Require(contents.Any(x=>x.Type == "text" && x.Value.Contains("Что на картинке?")), "Native reader did not find the new text.");
    var image = contents.FirstOrDefault(x=>x.Type == "image" && x.IsRef && x.Value == "пиксель.png")
        ?? throw new InvalidDataException("Native reader did not find the image reference.");
    var media = created.TryGetMedia(image) ?? throw new InvalidDataException("Native reader could not resolve the actual image.");
    Require(media.HasStream && media.StreamLength > 0, "Native reader could not open the actual image.");
    using var imageStream = media.Stream;
    Require(imageStream?.ReadByte() == 0x89 && imageStream.ReadByte() == 0x50, "Native reader opened the wrong media data.");

    using var original = await Read(1);
    using var edited = await Read(2);
    Require(edited.Package.Name == "Edited upstream", "Edited upstream package name not recognized.");
    Require(edited.Package.Rounds.Count == original.Package.Rounds.Count, "Upstream round count changed.");
    var before = original.Package.Rounds[0].Themes[0].Questions;
    var after = edited.Package.Rounds[0].Themes[0].Questions;
    Require(before.Count == after.Count && after[0].Right[0] == "Edited answer", "Upstream edited answer did not survive native load.");
    Require((before[0].Parameters["question"].ContentValue ?? []).Select(c=>c.Value)
        .SequenceEqual((after[0].Parameters["question"].ContentValue ?? []).Select(c=>c.Value)), "Media references changed in the upstream question.");
    Require(original.Images.SequenceEqual(edited.Images) && original.Video.SequenceEqual(edited.Video), "Upstream media collection changed.");

    using var structured = await Read(3);
    Require(structured.Package.Rounds.Count == 2 && structured.Package.Rounds[0].Name == "Копия раунда", "Round order incorrect.");
    foreach (var round in structured.Package.Rounds)
    {
        Require(round.Themes.Count == 2 && round.Themes[0].Name == "Копия темы", "Theme order incorrect.");
        foreach (var theme in round.Themes)
        {
            Require(theme.Questions.Count == 2, "Question duplication missing.");
            var texts = theme.Questions.Select(q => q.Parameters["question"].ContentValue!.First(c => c.Type == "text").Value);
            Require(texts.SequenceEqual(new[]{"Копия", "Первый"}), "Question order or copies incorrect.");
            foreach(var q in theme.Questions)
            {
                var parts = q.Parameters["question"].ContentValue!.ToArray();
                Require(parts[0].Type == "image" && parts[0].IsRef && parts[0].Value == "copy.png", "Content order or media reference incorrect.");
                Require(q.Right.SequenceEqual(new[]{"A"}), "Copied answer changed.");
                var asset = structured.TryGetMedia(parts[0]) ?? throw new InvalidDataException("Copied media reference unresolved.");
                Require(asset.HasStream && asset.StreamLength > 0, "Copied media unavailable.");
                using var stream = asset.Stream;
                Require(stream?.ReadByte() == 0x89, "Wrong copied media data.");
            }
        }
    }

    using var preview = await Read(4);
    var previewQuestions = preview.Package.Rounds[0].Themes[0].Questions;
    Require(previewQuestions.Count == 2, "Preview changed question count.");
    var previewQuestion = previewQuestions[0];
    Require(previewQuestion.Right.SequenceEqual(new[]{"B"}), "Preview changed selected answer.");
    var previewClue = previewQuestion.Parameters["question"].ContentValue!.ToArray();
    Require(previewClue.Select(c=>c.Type).SequenceEqual(new[]{"text","image","audio","image"}), "Preview changed clue order.");
    Require(previewClue[0].Value == "Line <b> one", "Preview changed escaped text.");
    Require(previewClue[1].IsRef && previewClue[1].Value == "pixel.png", "Preview changed image reference.");
    Require(previewClue[2].IsRef && previewClue[2].Value == "silence.wav", "Preview changed audio reference.");
    Require(!previewClue[3].IsRef && previewClue[3].Value == "https://example.invalid/never.png", "Preview changed external URI.");
    var reveal = previewQuestion.Parameters["answer"].ContentValue!.ToArray();
    Require(reveal.Length == 2 && reveal[0].Value == "Explanation" && reveal[1].IsRef && reveal[1].Value == "pixel.png", "Preview changed reveal order or content.");
    var revealMedia = preview.TryGetMedia(reveal[1]) ?? throw new InvalidDataException("Preview reveal media unresolved.");
    Require(revealMedia.HasStream && revealMedia.StreamLength > 0, "Preview reveal media unavailable.");
    using var revealStream = revealMedia.Stream;
    Require(revealStream?.ReadByte() == 0x89, "Preview changed reveal image.");

    Console.WriteLine("Official SIPackages 7.14.0 loaded all four Studio exports and verified rounds, answers, and embedded media.");
}
finally { workspace.Delete(recursive:true); }
