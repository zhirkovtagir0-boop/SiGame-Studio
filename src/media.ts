import type { ContentEntry } from "./siq";

export function mediaMimeType(entry: ContentEntry): string {
  const ext = entry.value.split(".").pop()?.toLowerCase() || "";
  const mimes: Record<string, string> = { jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", gif:"image/gif", webp:"image/webp", bmp:"image/bmp",
    mp3:"audio/mpeg", wav:"audio/wav", ogg:"audio/ogg", m4a:"audio/mp4", aac:"audio/aac", flac:"audio/flac", mp4:"video/mp4", webm:"video/webm", mov:"video/quicktime" };
  return mimes[ext] || "application/octet-stream";
}
