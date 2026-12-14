/**
 * Prüft den Dateianfang („Magic Bytes“), damit nur echte Bilder/Videos/Audios gespeichert werden,
 * egal welchen Dateityp der Browser behauptet (wie bei Lady Vanillaice, Content-Dreh-Fotos).
 */
export type DetectedKind = "image/jpeg" | "image/png" | "image/gif" | "image/webp" | "video/mp4" | "video/quicktime" | "video/webm" | "audio/mpeg" | "audio/ogg" | "audio/mp4";

export function detectMediaType(bytes: Uint8Array): DetectedKind | null {
  const b = bytes;
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  const ascii = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b.length < 12) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (ascii(0, "GIF87a") || ascii(0, "GIF89a")) return "image/gif";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return "video/webm";
  if (ascii(4, "ftyp")) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (brand === "qt  ") return "video/quicktime";
    if (brand.startsWith("M4A")) return "audio/mp4";
    return "video/mp4";
  }
  if (ascii(0, "OggS")) return "audio/ogg";
  if (ascii(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return null;
}

/** true, wenn der erkannte Typ zur gleichen Art (Bild/Video/Audio) gehört wie der angegebene. */
export function signatureMatches(declared: string, detected: DetectedKind | null) {
  if (!detected) return false;
  const kind = (t: string) => t.split("/")[0];
  if (!declared) return true;
  // webm/mp4 können Audio oder Video sein.
  if ((declared === "audio/webm" && detected === "video/webm") || (declared === "audio/mp4" && detected === "video/mp4")) return true;
  return kind(declared) === kind(detected);
}
