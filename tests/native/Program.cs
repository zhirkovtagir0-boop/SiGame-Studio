using SIPackages;

static void Require(bool condition, string message)
{
    if (!condition) throw new InvalidDataException(message);
}

if (args.Length != 3)
    throw new ArgumentException("Expected paths to Studio's export, the upstream sample, and its edited export.");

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

    Console.WriteLine("Official SIPackages 7.14.0 loaded both Studio exports and verified rounds, answers, and embedded media.");
}
finally { workspace.Delete(recursive:true); }
