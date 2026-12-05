const INDIAN_OR_URDU_LANGS = new Set([
  'hi',
  'ur',
  'pa',
  'bn',
  'mr',
  'gu',
  'ta',
  'te',
  'kn',
  'ml',
  'or',
  'as',
  'ne',
  'sd',
]);

const LRC_LINE_PREFIX_RE = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/;
const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';

export interface GoogleTranslateParsed {
  detectedLang: string;
  translatedLines: string[];
  romanizedLines: string[] | null;
}

export function isIndianOrUrduLang(lang: string): boolean {
  const base = lang.toLowerCase().split('-')[0];
  return INDIAN_OR_URDU_LANGS.has(base);
}

/**
 * Parses Google Translate's `dt=t&dt=rm` JSON array into detected language,
 * English translated lines, and romanized lines (when returned).
 */
export function parseGoogleTranslatePayload(payload: unknown): GoogleTranslateParsed | null {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    return null;
  }

  const detectedLang = typeof payload[2] === 'string' ? payload[2] : 'auto';
  const segments = payload[0] as unknown[];

  let translatedFull = '';
  let romanizedFull: string | null = null;

  for (const seg of segments) {
    if (!Array.isArray(seg)) continue;
    if (typeof seg[0] === 'string') {
      translatedFull += seg[0];
    }
    if (seg[0] === null && typeof seg[3] === 'string') {
      romanizedFull = seg[3];
    }
  }

  return {
    detectedLang,
    translatedLines: translatedFull.split('\n'),
    romanizedLines: romanizedFull !== null ? romanizedFull.split('\n') : null,
  };
}

/**
 * Splits LRC-tagged lines into timestamp prefixes + plain text bodies so
 * timestamps remain untouched during translation/transliteration.
 */
export function splitLrcLines(rawLrc: string): Array<{ prefix: string; text: string }> {
  return rawLrc.split(/\r?\n/).map((line) => {
    const match = LRC_LINE_PREFIX_RE.exec(line.trim());
    if (!match) {
      return { prefix: '', text: line.trim() };
    }
    return {
      prefix: match[1],
      text: match[2].trim(),
    };
  });
}

async function fetchTranslateChunk(
  lines: readonly string[],
  sourceLang: string,
  signal?: AbortSignal,
): Promise<GoogleTranslateParsed | null> {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: sourceLang,
    tl: 'en',
    dt: 't',
    q: lines.join('\n'),
  });
  params.append('dt', 'rm');

  const res = await fetch(`${TRANSLATE_URL}?${params.toString()}`, { signal });
  if (!res.ok) return null;
  const json = (await res.json()) as unknown;
  return parseGoogleTranslatePayload(json);
}

function pickRepresentativeSample(lines: readonly string[]): string[] {
  const nonEmpty = lines.filter((l) => l.trim().length > 0 && !/^\[.*\]$/.test(l.trim()));
  const sample: string[] = [];
  let charCount = 0;
  for (const line of nonEmpty) {
    sample.push(line);
    charCount += line.length;
    if (sample.length >= 6 || charCount >= 280) break;
  }
  return sample;
}

async function convertPlainLines(
  lines: readonly string[],
  signal?: AbortSignal,
): Promise<string[] | null> {
  const nonEmptyIndices: number[] = [];
  const nonEmptyTexts: string[] = [];
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.length > 0 && !/^\[.*\]$/.test(trimmed)) {
      nonEmptyIndices.push(idx);
      nonEmptyTexts.push(trimmed);
    }
  });

  if (nonEmptyTexts.length === 0) return [...lines];

  const sample = pickRepresentativeSample(nonEmptyTexts);
  const probe = await fetchTranslateChunk(sample, 'auto', signal);
  if (!probe) return null;

  const lang = probe.detectedLang;
  if (lang.toLowerCase().startsWith('en')) {
    return [...lines];
  }

  const useRomanized = isIndianOrUrduLang(lang);

  // Batch non-empty lines into <=650-char chunks so GET URLs stay well under browser limits
  const convertedTexts: string[] = [];
  let batch: string[] = [];
  let batchChars = 0;

  async function flushBatch() {
    if (batch.length === 0) return;
    const parsed = await fetchTranslateChunk(batch, lang, signal);
    if (!parsed) {
      convertedTexts.push(...batch);
    } else if (useRomanized) {
      const rom = parsed.romanizedLines;
      for (let i = 0; i < batch.length; i += 1) {
        const candidate = rom?.[i]?.trim();
        convertedTexts.push(candidate || batch[i]);
      }
    } else {
      const tr = parsed.translatedLines;
      for (let i = 0; i < batch.length; i += 1) {
        const candidate = tr[i]?.trim();
        convertedTexts.push(candidate || batch[i]);
      }
    }
    batch = [];
    batchChars = 0;
  }

  for (const text of nonEmptyTexts) {
    if (batch.length > 0 && (batchChars + text.length > 650 || batch.length >= 16)) {
      await flushBatch();
    }
    batch.push(text);
    batchChars += text.length + 1;
  }
  await flushBatch();

  const output = [...lines];
  for (let i = 0; i < nonEmptyIndices.length; i += 1) {
    output[nonEmptyIndices[i]] = convertedTexts[i] ?? lines[nonEmptyIndices[i]];
  }
  return output;
}

/**
 * Converts Indian/Urdu lyrics to Hinglish (Romanized) and other non-English
 * lyrics to English, preserving LRC timestamps if present.
 */
export async function localizeLyricsText(
  input: { syncedLyrics?: string; plainLyrics?: string },
  signal?: AbortSignal,
): Promise<{ syncedLyrics?: string; plainLyrics?: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return input;
  }

  let nextSynced = input.syncedLyrics;
  let nextPlain = input.plainLyrics;

  try {
    if (input.syncedLyrics) {
      const split = splitLrcLines(input.syncedLyrics);
      const converted = await convertPlainLines(
        split.map((s) => s.text),
        signal,
      );
      if (converted) {
        nextSynced = split
          .map((item, idx) =>
            item.prefix ? `${item.prefix} ${converted[idx]}`.trimEnd() : converted[idx],
          )
          .join('\n');
      }
    }

    if (input.plainLyrics) {
      const rawLines = input.plainLyrics.split(/\r?\n/);
      const converted = await convertPlainLines(rawLines, signal);
      if (converted) {
        nextPlain = converted.join('\n');
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return input;
  }

  return {
    syncedLyrics: nextSynced,
    plainLyrics: nextPlain,
  };
}
