const EXT_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  pdf: 'application/pdf',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/plain',
  csv: 'text/plain',
  json: 'application/json',
  zip: 'application/zip',
  apk: 'application/vnd.android.package-archive',
};

export interface SharedTextInput {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}

export function composeSharedText(input: SharedTextInput): string {
  const title = input.title?.trim() ?? '';
  const text = input.text?.trim() ?? '';
  const url = input.url?.trim() ?? '';

  const parts: string[] = [];
  const hasTitleInText = Boolean(title && text && text.includes(title));
  const hasTitleInUrl = Boolean(title && url && url === title);

  if (title && !hasTitleInText && !hasTitleInUrl) {
    parts.push(title);
  }
  if (text) {
    parts.push(text);
  }

  const combinedSoFar = parts.join('\n');
  if (url && !combinedSoFar.includes(url)) {
    parts.push(url);
  }

  return parts.join('\n').trim();
}

export function ensureShareableMimeType(
  filename: string,
  mimeType?: string | null,
): string {
  const normalized = mimeType?.trim() ?? '';
  if (normalized && normalized.toLowerCase() !== 'application/octet-stream') {
    return normalized;
  }

  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === filename.length - 1) {
    return 'application/octet-stream';
  }
  const ext = filename.slice(dotIdx + 1).toLowerCase();
  return EXT_MIME_MAP[ext] ?? 'application/octet-stream';
}
