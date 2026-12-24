const {
  computeRevisionContentHash,
  sealRevisionContentHash,
} = require('./periodical-revision');

const SUMMARY_VERSION = 'constrained-summary-v1';
const THEME_DEFINITIONS = Object.freeze({
  research_models: '研究与模型',
  products_tools: '产品与工具',
  engineering_open_source: '工程与开源',
  industry_business: '产业与商业',
  community_practice: '社区与实践',
  creation_methods: '创作与方法',
});
const THEME_KEYS = Object.freeze(Object.keys(THEME_DEFINITIONS));
const CHINESE_WORD_SEGMENTER = new Intl.Segmenter('zh', { granularity: 'word' });
const NON_NUMERIC_CHINESE_LEXEMES = new Set([
  '一方面',
  '一般',
  '一致',
  '一旦',
  '十分',
  '陆续',
  '陸續',
]);
// Everyday words that merely start with a numeral character. A preceding numeral ("三百度") keeps the number reading.
const NON_NUMERIC_CHINESE_PHRASES = /(?<![零〇一二两兩三四五六七八九十百千万萬亿億\p{Nd}])(?:第三方|几何|幾何|几乎|幾乎|半导体|半導體|两者|兩者|二者|百度|百科|百川|千问|千問|三星|四川|五角大楼|二维|二維|三维|三維|二进制|二進制|二手|万物|萬物|万能|萬能|万维网|千兆|百分比|百分点|百分點|陆生|陸生|陆地|陸地|大陆|大陸|着陆|著陸|登陆|登陸)/gu;
const ENGLISH_NUMBER_WORDS = Object.freeze([
  ['one', 'first'], ['two', 'second'], ['three', 'third'], ['four', 'fourth'], ['five', 'fifth'],
  ['six', 'sixth'], ['seven', 'seventh'], ['eight', 'eighth'], ['nine', 'ninth'], ['ten', 'tenth'],
  ['eleven', 'eleventh'], ['twelve', 'twelfth'], ['thirteen', 'thirteenth'],
  ['fourteen', 'fourteenth'], ['fifteen', 'fifteenth'], ['sixteen', 'sixteenth'],
  ['seventeen', 'seventeenth'], ['eighteen', 'eighteenth'], ['nineteen', 'nineteenth'],
]);
const ENGLISH_TENS = Object.freeze(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']);
const ENGLISH_TENS_PATTERN = new RegExp(
  `\\b(${ENGLISH_TENS.join('|')})(?:[\\s-](${ENGLISH_NUMBER_WORDS.slice(0, 9).map(([cardinal]) => cardinal).join('|')}))?\\b`,
  'giu',
);
// "March" and "May" are also ordinary words, so those two need a date around them.
const ENGLISH_MONTHS = Object.freeze([
  /\bJan(?:uary)?\b/u, /\bFeb(?:ruary)?\b/u, /\bMar(?:ch)?\b\.?(?=\s+\d)|(?<=\d\s+)Mar(?:ch)?\b/u,
  /\bApr(?:il)?\b/u, /\bMay\b(?=\s+\d)|(?<=\d\s+)May\b/u, /\bJune?\b/u,
  /\bJuly?\b/u, /\bAug(?:ust)?\b/u, /\bSept?(?:ember)?\b/u,
  /\bOct(?:ober)?\b/u, /\bNov(?:ember)?\b/u, /\bDec(?:ember)?\b/u,
]);
const PERIODICAL_SUMMARY_JSON_SCHEMA = Object.freeze({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['overview', 'events', 'themes'],
  properties: {
    overview: { type: 'string', minLength: 1, maxLength: 600 },
    events: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'themeKey', 'title', 'summary', 'evidenceIds'],
        properties: {
          id: { type: 'string', minLength: 1, maxLength: 240 },
          themeKey: { type: 'string', enum: THEME_KEYS },
          title: { type: 'string', minLength: 1, maxLength: 160 },
          summary: { type: 'string', minLength: 1, maxLength: 600 },
          evidenceIds: {
            type: 'array',
            minItems: 1,
            uniqueItems: true,
            items: { type: 'string', minLength: 1, maxLength: 240 },
          },
        },
      },
    },
    themes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['themeKey', 'trendNote'],
        properties: {
          themeKey: { type: 'string', enum: THEME_KEYS },
          trendNote: { type: 'string', minLength: 1, maxLength: 320 },
        },
      },
    },
  },
});

function boundedText(value, limit) {
  return Array.from(String(value || '').replace(/\s+/g, ' ').trim()).slice(0, limit).join('');
}

// A stored excerpt stops at 280 characters, often mid-sentence, and the model reads half a sentence
// as a fact ("However the GTM never qu…" became progress). Drop the cut sentence before sending it,
// unless little text would remain.
const SENTENCE_END = /[。！？]["'”’」』）]*|(?<!\b(?:[A-Z]|Mr|Mrs|Ms|Dr|St|vs|No|Inc|Ltd|Corp|e\.g|i\.e))[.!?]["'”’)\]]*(?=\s)/gu;
const MIN_WHOLE_SENTENCES_LENGTH = 60;

function completeSentences(value, limit) {
  const full = String(value || '').replace(/\s+/g, ' ').trim();
  const text = boundedText(full, limit);
  if (text === full && !/(?:…|\.{3})$/u.test(text)) return text;
  const ends = [...text.replace(/(?:…|\.{3})$/u, '').matchAll(SENTENCE_END)];
  const last = ends.at(-1);
  const whole = last ? text.slice(0, last.index + last[0].length) : '';
  return Array.from(whole).length >= MIN_WHOLE_SENTENCES_LENGTH ? whole : text;
}

// A Hacker News summary opens with its points and comment count, and often holds nothing else, so the
// model repeated them as the news. The replies it quotes are comments, not the article's own words.
function evidenceExcerpt(value) {
  return String(value || '')
    .replace(/^Hacker News(?:：\d+ (?:points|comments)(?: \/ \d+ comments)?)?(?:。|$)\s*/u, '')
    // Older entries kept the feed's own link and count lines.
    .replace(/^Article URL: \S+\s*/u, '')
    .replace(/(?:^|\s)Comments URL: \S+(?: Points: \d+)?(?: # Comments: \d+)?|^Comments$/u, '')
    .replace(/^作者回复：/u, 'Hacker News 提交者评论：')
    .replace(/^讨论摘录：/u, 'Hacker News 网友评论：');
}

function createSummaryEvidencePackage(issue) {
  return {
    schemaVersion: SUMMARY_VERSION,
    issue: {
      id: issue.issue.id,
      cadence: issue.issue.cadence,
      periodKey: issue.issue.periodKey,
    },
    events: issue.events.map(event => ({
      id: event.id,
      selectionReason: boundedText(event.whySelected, 320),
      evidence: issue.evidence
        .filter(item => item.eventId === event.id)
        .sort((left, right) => left.displayOrder - right.displayOrder)
        .map(item => ({
          id: item.entryId,
          sourceLabels: (Array.isArray(item.sourceLabels) ? item.sourceLabels : [])
            .slice(0, 12)
            .map(label => boundedText(label, 80)),
          title: boundedText(item.entryTitle, 240),
          titleZh: item.entryTitleZh ? boundedText(item.entryTitleZh, 240) : null,
          excerpt: completeSentences(evidenceExcerpt(item.summaryExcerpt), 280),
          publishedAt: new Date(item.effectivePublishedAt).toISOString(),
        })),
    })),
  };
}

// Hash computation and published-revision semantics live in the revision
// module; this module owns constrained AI expression only.
const computePeriodicalContentHash = computeRevisionContentHash;

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, expected, path, errors) {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return false;
  }
  const expectedSet = new Set(expected);
  for (const key of Object.keys(value)) {
    if (!expectedSet.has(key)) errors.push(`${path}.${key}: unknown field`);
  }
  for (const key of expected) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) errors.push(`${path}.${key}: missing field`);
  }
  return true;
}

function numericTokens(value) {
  const normalized = String(value || '')
    .normalize('NFKC')
    .replace(/[−﹣‒–—]/gu, '-')
    .replace(/[⁄∕]/gu, '/')
    .replace(/٫/gu, '.')
    .replace(/٬/gu, ',')
    // "GPT-5" names a version; only a free-standing hyphen is a minus sign.
    .replace(/(?<=[A-Za-z])-(?=\s*\p{Nd})/gu, ' ')
    .replace(NON_NUMERIC_CHINESE_PHRASES, ' ');
  const decimal = '(?:\\p{Nd}+(?:[,_]\\p{Nd}+)*(?:\\.\\p{Nd}+)?|\\.\\p{Nd}+)';
  const arabicPattern = new RegExp(`(?:[$€£¥₹₽₩]\\s*)?[+\\-±~≈<>≤≥]?\\s*${decimal}(?:\\s*\\/\\s*${decimal})?(?:[eE][+\\-]?\\p{Nd}+)?(?:\\s*(?:%|‰|‱))?(?:\\s*(?:-|~|≈|:)\\s*[+\\-]?${decimal}(?:[eE][+\\-]?\\p{Nd}+)?(?:\\s*(?:%|‰|‱))?)*`, 'gu');
  const lowerDigits = '零〇○一二两兩俩倆三四五六七八九';
  const lowerUnits = '十百千万萬亿億兆';
  const financialDigits = '壹贰貳叁參肆伍陆陸柒捌玖';
  const financialUnits = '拾佰仟萬万億亿兆';
  const shorthandNumbers = '廿卅卌';
  const chineseDigits = `${lowerDigits}${financialDigits}`;
  const chineseNumberCharacters = `${chineseDigits}${lowerUnits}${financialUnits}${shorthandNumbers}`;
  const approximateDigits = '几幾';
  const approximateMarkers = `余多来${approximateDigits}`;
  const measureWords = '(?:个|個|项|項|条|條|次|倍|年|月|日|天|周|週|季度|小时|小時|分钟|分鐘|秒|人|名|位|家|款|件|例|种|種|组|組|份|期|页|頁|章|节|節|元|美元|%)';
  const financialNumber = `(?:(?=[${financialDigits}${financialUnits}]*[${financialUnits}])[${financialDigits}][${financialDigits}${financialUnits}]+|[${financialDigits}]{2,}(?=${measureWords}|(?!\\p{Script=Han})))`;
  const structuredNumber = `(?:[${lowerDigits}][${lowerDigits}${lowerUnits}]+|十[${lowerDigits}${lowerUnits}]+|${financialNumber}|拾[${financialDigits}${financialUnits}]+|[${shorthandNumbers}])`;
  const rawNumber = `[${chineseNumberCharacters}]+(?:[点點][${chineseDigits}]+)?`;
  const compoundNumber = `${rawNumber}(?:(?:分之|至|到|比|[-~≈:])${rawNumber})+`;
  const approximateNumber = `(?:[数數][${chineseNumberCharacters}]+(?:[${approximateMarkers}])?|[${approximateDigits}][${chineseNumberCharacters}]+(?:[${approximateMarkers}])?|[${chineseNumberCharacters}]+[${approximateMarkers}])`;
  const contextualNumber = `(?:第${rawNumber}|(?:${rawNumber}(?:余|多|来)?|半)(?=${measureWords})|(?<!\\p{Script=Han})[${chineseNumberCharacters}半](?!\\p{Script=Han}))`;
  const chineseNumber = `(?:${compoundNumber}|${approximateNumber}|[${chineseDigits}]+[点點][${chineseDigits}]+|[${chineseNumberCharacters}]+成(?:[${chineseDigits}]|半)?|${structuredNumber}|${contextualNumber})`;
  const chinesePattern = new RegExp(`(?:[$€£¥₹₽₩]\\s*)?(?:[+\\-±~≈<>≤≥负負]|(?<!\\p{Script=Han})正)?\\s*${chineseNumber}`, 'gu');
  const singleChineseNumber = new RegExp(`^[${chineseNumberCharacters}${approximateDigits}半]$`, 'u');
  const chineseNumberCharacterSet = new Set(Array.from(`${chineseNumberCharacters}${approximateDigits}半`));
  const approximateCharacterSet = new Set(Array.from(approximateMarkers));
  const wordSegments = [...CHINESE_WORD_SEGMENTER.segment(normalized)].filter(part => part.isWordLike);
  const uncoveredChineseTokens = wordSegments.flatMap((part, index) => {
    if (NON_NUMERIC_CHINESE_LEXEMES.has(part.segment)) return [];
    if (singleChineseNumber.test(part.segment)) {
      const next = wordSegments[index + 1];
      const joinsRepeatedLexeme = next
        && part.index + part.segment.length === next.index
        && next.segment.startsWith(part.segment);
      return joinsRepeatedLexeme ? [] : [part.segment];
    }
    const characters = Array.from(part.segment);
    let prefixLength = 0;
    while (chineseNumberCharacterSet.has(characters[prefixLength])) prefixLength += 1;
    while (prefixLength > 0 && approximateCharacterSet.has(characters[prefixLength])) prefixLength += 1;
    const hasHanSuffix = prefixLength > 0
      && prefixLength < characters.length
      && /\p{Script=Han}/u.test(characters[prefixLength]);
    return hasHanSuffix ? [characters.slice(0, prefixLength).join('')] : [];
  });
  const matches = [
    ...(normalized.match(arabicPattern) || []),
    ...(normalized.match(chinesePattern) || []),
    ...uncoveredChineseTokens,
  ];
  return matches.map(token => token.replace(/\s+/gu, '').toLowerCase());
}

const DOTTED_NAME = /(?<![\p{L}\p{N}_-])(?:[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.)+[a-z]{1,63}(?![\p{L}\p{N}_-])/giu;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Product names such as "Node.js" or "GL.iNet" look like domains. They are allowed only when the
// evidence itself uses the bare name, never when it appears there as part of a link.
function evidenceDottedNames(evidencePackage, eventIds) {
  const names = new Set();
  for (const event of evidencePackage.events) {
    if (eventIds && !eventIds.has(event.id)) continue;
    for (const item of event.evidence) {
      for (const value of [item.title, item.titleZh, item.excerpt]) {
        const text = String(value || '')
          .normalize('NFKC')
          .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/giu, ' ')
          .replace(/\S+\.[a-z]{2,63}[/:?#]\S*/giu, ' ');
        for (const name of text.match(DOTTED_NAME) || []) names.add(name.toLowerCase());
      }
    }
  }
  return names;
}

function containsUrl(value, allowedNames = new Set()) {
  let text = String(value || '')
    // A fullwidth colon is Chinese punctuation ("garak：扫描工具"), not a URL scheme separator.
    .replace(/：/gu, '，')
    .normalize('NFKC');
  for (const name of allowedNames) {
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}_.@/-])${escapeRegExp(name)}(?![\\p{L}\\p{N}_-]|[/:?#.]\\S)`, 'giu'), ' ');
  }
  return /\[[^\]]+\]\([^)]+\)/u.test(text)
    || /\b[a-z][a-z0-9+.-]*:(?:\/\/\S|[!-~])/iu.test(text)
    || /(?:^|[^\p{L}\p{N}_-])\/\/[^\s]+/u.test(text)
    || /(?:^|[^\p{L}\p{N}_-])(?:www\.)?(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,62}[\p{L}\p{N}])?\.)+(?:\p{L}{1,63}|xn--[a-z0-9-]{2,59})(?=$|[\s/]|\p{P}|\p{S})/iu.test(text)
    // "。" can stand in for a domain dot, but it normally ends a sentence. Only a lowercase label that
    // stops right there reads as a domain; "……动态。社区讨论 Redis" is two sentences.
    || /[\p{L}\p{N}][。｡](?:[a-z]{1,63}|xn--[a-z0-9-]{2,59})(?=$|[/:?#。｡])/u.test(text)
    || /(?:^|[^\d])(?:\d{1,3}\.){3}\d{1,3}(?=$|[\s/]|\p{P}|\p{S})/u.test(text)
    || /\[[0-9a-f:]{2,}\](?::\d+)?(?:[/?#][^\s]*)?/iu.test(text);
}

function chineseInteger(value) {
  const digits = '零一二三四五六七八九';
  if (value < 10) return digits[value];
  const tens = Math.floor(value / 10);
  return `${tens === 1 ? '' : digits[tens]}十${value % 10 ? digits[value % 10] : ''}`;
}

const CHINESE_INTEGERS = new Map(Array.from({ length: 99 }, (_, index) => [chineseInteger(index + 1), index + 1]));
CHINESE_INTEGERS.set('两', 2);
CHINESE_INTEGERS.set('兩', 2);

// The same small number may be written "three", "3" or "三"; translating it is not inventing it.
function equivalentNumberTokens(value) {
  const cardinals = new Set();
  const ordinals = new Set();
  const text = String(value || '').normalize('NFKC');
  ENGLISH_NUMBER_WORDS.forEach(([cardinal, ordinal], index) => {
    if (new RegExp(`\\b${cardinal}\\b`, 'iu').test(text)) cardinals.add(index + 1);
    if (new RegExp(`\\b${ordinal}\\b`, 'iu').test(text)) ordinals.add(index + 1);
  });
  for (const [, tens, unit] of text.matchAll(ENGLISH_TENS_PATTERN)) {
    const units = unit ? ENGLISH_NUMBER_WORDS.findIndex(([cardinal]) => cardinal === unit.toLowerCase()) + 1 : 0;
    cardinals.add(((ENGLISH_TENS.indexOf(tens.toLowerCase()) + 2) * 10) + units);
  }
  ENGLISH_MONTHS.forEach((pattern, index) => {
    if (pattern.test(text)) cardinals.add(index + 1);
  });
  if (/\ba decade\b/iu.test(text)) cardinals.add(10);
  for (const match of text.matchAll(/(?<![\d.,])(\d{1,2})(?:st|nd|rd|th)\b/giu)) ordinals.add(Number(match[1]));
  const tokens = new Set();
  for (const token of numericTokens(value)) {
    if (/^[1-9]\d?$/.test(token)) cardinals.add(Number(token));
    else if (CHINESE_INTEGERS.has(token)) cardinals.add(CHINESE_INTEGERS.get(token));
    else if (token.startsWith('第') && CHINESE_INTEGERS.has(token.slice(1))) ordinals.add(CHINESE_INTEGERS.get(token.slice(1)));
    const plain = token.replace(/^[$€£¥₹₽₩]/u, '').replace(/,(?=\d{3})/gu, '');
    if (plain !== token) tokens.add(plain);
  }
  if (/\bzero\b/iu.test(text)) for (const zero of ['零', '0']) tokens.add(zero);
  if (/\b(?:few|several)\b/iu.test(text)) tokens.add('几');
  if (/\b(?:decades|dozens)\b/iu.test(text)) for (const decades of ['十', '数十', '几十']) tokens.add(decades);
  if (/\ba decade or two\b/iu.test(text)) {
    cardinals.add(20);
    for (const range of ['一二十', '十到二十', '十至二十']) tokens.add(range);
  }
  for (const number of cardinals) {
    if (number < 1 || number > 99) continue;
    tokens.add(String(number));
    tokens.add(chineseInteger(number));
    if (number === 2) tokens.add('两');
  }
  for (const number of ordinals) {
    if (number < 1 || number > 99) continue;
    tokens.add(String(number));
    tokens.add(`第${chineseInteger(number)}`);
  }
  return tokens;
}

const ENGLISH_MAGNITUDES = Object.freeze({
  k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, trillion: 1e12,
});
const CHINESE_MAGNITUDES = Object.freeze({ 万: 1e4, 百万: 1e6, 千万: 1e7, 亿: 1e8, 万亿: 1e12 });

function amountKey(number, magnitude = 1) {
  return `=${Number((Number(number.replace(/,/gu, '')) * magnitude).toPrecision(12))}`;
}

// "18 million" is "1800 万" in Chinese. Only the whole amount counts as supported, never "1800" alone.
function evidenceAmounts(value) {
  const text = String(value || '').normalize('NFKC');
  return [
    ...[...text.matchAll(/(?<![\p{L}\p{N}.,])(\d+(?:,\d{3})*(?:\.\d+)?)(?:[\s-]?(thousand|million|billion|trillion)|([kKMB]|bn))(?![\p{L}\p{N}])/giu)]
      // A lowercase "m" or "b" is as likely metres or bits.
      .filter(match => match[2] || /^(?:[kKMB]|bn)$/u.test(match[3]))
      .map(match => amountKey(match[1], ENGLISH_MAGNITUDES[(match[2] || match[3]).toLowerCase()])),
    ...[...text.matchAll(/(?<![\p{L}\p{N}.,])\d{1,3}(?:,\d{3})+(?![\p{L}\p{N},]|\.\d)/gu)]
      .map(match => amountKey(match[0])),
  ];
}

function withoutConvertedAmounts(value, supported) {
  return value.replace(
    /(?<![\p{N}.,+\-~≈<>≤≥±/])(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万亿|百万|千万|万|亿)(?![\p{N}零一二两三四五六七八九十百千万亿余多~\-/])/gu,
    (match, number, unit) => (supported.has(amountKey(number, CHINESE_MAGNITUDES[unit])) ? ' ' : match),
  );
}

function supportedNumbers(evidencePackage, eventIds, structuralCounts = []) {
  const supported = new Set();
  const scopedEvents = eventIds === undefined
    ? evidencePackage.events
    : evidencePackage.events.filter(event => eventIds.has(event.id));
  const evidenceText = [
    evidencePackage.issue.periodKey,
    ...scopedEvents.flatMap(event => [
      event.selectionReason,
      ...event.evidence.flatMap(item => [
        item.title,
        item.titleZh,
        item.excerpt,
        item.publishedAt,
      ]),
    ]),
  ];
  for (const value of evidenceText) {
    for (const token of numericTokens(value)) supported.add(token);
  }
  for (const event of scopedEvents) {
    for (const item of event.evidence) {
      for (const value of [item.title, item.titleZh, item.excerpt]) {
        for (const token of equivalentNumberTokens(value)) supported.add(token);
        for (const amount of evidenceAmounts(value)) supported.add(amount);
      }
    }
  }
  for (const count of structuralCounts) {
    supported.add(String(count));
    for (const token of equivalentNumberTokens(count)) supported.add(token);
  }
  // A lone "一" is almost always the article in "一个", "一位" or "一项".
  supported.add('一');
  return supported;
}

function sentenceCount(value) {
  return String(value || '')
    .split(/[。！？!?]+|(?<!\d)\.(?=\s|$)/u)
    .map(part => part.trim())
    .filter(Boolean)
    .length;
}

const LISTED_NAME = '[A-Za-z][A-Za-z0-9.+_-]*(?: [A-Za-z0-9][A-Za-z0-9.+_-]*){0,4}';
const COUNTED_LIST = new RegExp(
  `(?<![A-Za-z0-9.+_-])(${LISTED_NAME}(?:\\s*、\\s*${LISTED_NAME})*\\s*(?:和|与|及|以及)\\s*${LISTED_NAME})(\\s*)([2-9两三四五六七八九])(?=\\s*[个款项种家])`,
  'gu',
);

// "A 和 B 两个模型" counts names the sentence itself lists, so the text proves the number.
function withoutListedCounts(value) {
  return value.replace(COUNTED_LIST, (match, list, space, number) => {
    const names = list.split(/、|以及|和|与|及/u).length;
    return names === (CHINESE_INTEGERS.get(number) || Number(number)) ? `${list}${space}` : match;
  });
}

function validateGeneratedText(value, path, {
  maxLength,
  minSentences,
  maxSentences,
  numbers,
  names,
}, errors) {
  if (typeof value !== 'string' || !value.trim()) {
    errors.push(`${path}: expected non-empty text`);
    return;
  }
  if (value !== value.trim()) errors.push(`${path}: surrounding whitespace is not allowed`);
  if (Array.from(value).length > maxLength) errors.push(`${path}: exceeds ${maxLength} characters`);
  if (/[\u0000-\u001f\u007f]/u.test(value)) errors.push(`${path}: control characters are not allowed`);
  if (containsUrl(value, names)) {
    errors.push(`${path}: URLs are not allowed`);
  }
  for (const token of numericTokens(withoutConvertedAmounts(withoutListedCounts(value), numbers))) {
    if (!numbers.has(token)) errors.push(`${path} (${token.slice(0, 24)}): unsupported number`);
  }
  if (minSentences !== undefined) {
    const count = sentenceCount(value);
    if (count < minSentences || count > maxSentences) {
      errors.push(`${path}: expected ${minSentences}-${maxSentences} sentences`);
    }
  }
}

function validateSummaryOutput(output, evidencePackage) {
  const errors = [];
  const overviewNumbers = supportedNumbers(
    evidencePackage,
    undefined,
    [evidencePackage.events.length],
  );
  if (!exactKeys(output, ['overview', 'events', 'themes'], 'root', errors)) return errors;
  validateGeneratedText(output.overview, 'overview', {
    maxLength: 600,
    minSentences: 2,
    maxSentences: 3,
    numbers: overviewNumbers,
    names: evidenceDottedNames(evidencePackage),
  }, errors);

  const expectedEventIds = evidencePackage.events.map(event => event.id);
  const expectedEventSet = new Set(expectedEventIds);
  const evidenceEventMap = new Map(evidencePackage.events.map(event => [event.id, event]));
  const seenEventIds = new Set();
  const usedThemeKeys = new Set();
  const themeEventIds = new Map();
  if (!Array.isArray(output.events)) {
    errors.push('events: expected an array');
  } else {
    if (output.events.length !== expectedEventIds.length) {
      errors.push(`events: expected ${expectedEventIds.length} events`);
    }
    output.events.forEach((event, index) => {
      const path = `events[${index}]`;
      if (!exactKeys(event, ['id', 'themeKey', 'title', 'summary', 'evidenceIds'], path, errors)) return;
      if (typeof event.id !== 'string' || !expectedEventSet.has(event.id)) {
        errors.push(`${path}.id: unknown Event ID`);
      } else {
        if (seenEventIds.has(event.id)) errors.push(`${path}.id: duplicate Event ID`);
        seenEventIds.add(event.id);
        if (event.id !== expectedEventIds[index]) errors.push(`${path}.id: Event order changed`);
      }
      if (!THEME_KEYS.includes(event.themeKey)) {
        errors.push(`${path}.themeKey: unsupported theme`);
      } else {
        usedThemeKeys.add(event.themeKey);
        if (!themeEventIds.has(event.themeKey)) themeEventIds.set(event.themeKey, new Set());
        if (expectedEventSet.has(event.id)) themeEventIds.get(event.themeKey).add(event.id);
      }
      const eventNumbers = supportedNumbers(evidencePackage, new Set([event.id]));
      const eventNames = evidenceDottedNames(evidencePackage, new Set([event.id]));
      validateGeneratedText(event.title, `${path}.title`, {
        maxLength: 160,
        numbers: eventNumbers,
        names: eventNames,
      }, errors);
      validateGeneratedText(event.summary, `${path}.summary`, {
        maxLength: 600,
        minSentences: 1,
        maxSentences: 3,
        numbers: eventNumbers,
        names: eventNames,
      }, errors);

      if (!Array.isArray(event.evidenceIds)) {
        errors.push(`${path}.evidenceIds: expected an array`);
        return;
      }
      const evidenceEvent = evidenceEventMap.get(event.id);
      const allowed = new Set((evidenceEvent && evidenceEvent.evidence || [])
        .map(item => item.id));
      const seenEvidenceIds = new Set();
      for (const evidenceId of event.evidenceIds) {
        if (typeof evidenceId !== 'string' || !allowed.has(evidenceId)) {
          errors.push(`${path}.evidenceIds: unknown evidence ID`);
        }
        if (seenEvidenceIds.has(evidenceId)) errors.push(`${path}.evidenceIds: duplicate evidence ID`);
        seenEvidenceIds.add(evidenceId);
      }
      for (const evidenceId of allowed) {
        if (!seenEvidenceIds.has(evidenceId)) errors.push(`${path}.evidenceIds: missing evidence ID`);
      }
    });
  }
  for (const eventId of expectedEventIds) {
    if (!seenEventIds.has(eventId)) errors.push(`events.${eventId}: missing Event ID`);
  }

  const seenThemeKeys = new Set();
  if (!Array.isArray(output.themes)) {
    errors.push('themes: expected an array');
  } else {
    output.themes.forEach((theme, index) => {
      const path = `themes[${index}]`;
      if (!exactKeys(theme, ['themeKey', 'trendNote'], path, errors)) return;
      if (!THEME_KEYS.includes(theme.themeKey)) errors.push(`${path}.themeKey: unsupported theme`);
      if (seenThemeKeys.has(theme.themeKey)) errors.push(`${path}.themeKey: duplicate theme`);
      seenThemeKeys.add(theme.themeKey);
      const themeNumbers = supportedNumbers(
        evidencePackage,
        themeEventIds.get(theme.themeKey) || new Set(),
        [(themeEventIds.get(theme.themeKey) || new Set()).size],
      );
      validateGeneratedText(theme.trendNote, `${path}.trendNote`, {
        maxLength: 320,
        minSentences: 1,
        maxSentences: 2,
        numbers: themeNumbers,
        names: evidenceDottedNames(evidencePackage, themeEventIds.get(theme.themeKey) || new Set()),
      }, errors);
    });
  }
  for (const themeKey of usedThemeKeys) {
    if (!seenThemeKeys.has(themeKey)) errors.push(`themes.${themeKey}: missing theme`);
  }
  for (const themeKey of seenThemeKeys) {
    if (!usedThemeKeys.has(themeKey)) errors.push(`themes.${themeKey}: theme has no Event`);
  }
  return [...new Set(errors)];
}

function applyGeneratedSummary(issue, output, response) {
  const outputEvents = new Map(output.events.map(event => [event.id, event]));
  const outputThemes = new Map((Array.isArray(output.themes) ? output.themes : [])
    .map(theme => [theme.themeKey, theme]));
  const themes = [];
  const themeMap = new Map();
  const events = issue.events.map(event => {
    const expression = outputEvents.get(event.id);
    if (!themeMap.has(expression.themeKey)) {
      const theme = {
        id: `${issue.issue.id}:theme:${expression.themeKey}`,
        themeKey: expression.themeKey,
        title: THEME_DEFINITIONS[expression.themeKey],
        trendNote: outputThemes.get(expression.themeKey).trendNote,
        displayOrder: themes.length,
      };
      themes.push(theme);
      themeMap.set(expression.themeKey, theme);
    }
    return {
      ...event,
      themeId: themeMap.get(expression.themeKey).id,
      title: expression.title,
      summary: expression.summary,
      summaryEvidenceIds: [...expression.evidenceIds],
    };
  });
  const generated = {
    ...issue,
    issue: {
      ...issue.issue,
      overview: output.overview,
      summaryVersion: SUMMARY_VERSION,
      summaryStatus: 'generated',
      provider: boundedText(response && response.provider, 80) || null,
      model: boundedText(response && response.model, 160) || null,
      contentHash: '',
    },
    themes,
    events,
  };
  return sealRevisionContentHash(generated);
}

// After the repair, an Event whose only fault is an unsupported number goes back to its source text.
// Any other violation, or one in the overview or in every Event, still rejects the whole document.
function restoreUnsupportedText(issue, output, errors) {
  const events = new Set();
  const themes = new Set();
  for (const error of errors) {
    // A theme nobody uses is never rendered.
    if (/^themes\.[a-z_]+: theme has no Event$/u.test(error)) continue;
    const match = /^(events|themes)\[(\d+)\]\.(?:title|summary|trendNote) \([^)]*\): unsupported number$/u.exec(error);
    if (!match) return null;
    (match[1] === 'events' ? events : themes).add(Number(match[2]));
  }
  if (events.size >= output.events.length) return null;
  return {
    ...output,
    events: output.events.map((event, index) => {
      if (!events.has(index)) return event;
      const original = issue.events[index];
      return {
        ...event,
        title: original.title,
        summary: original.summary,
        evidenceIds: original.summaryEvidenceIds,
      };
    }),
    themes: output.themes.map((theme, index) => (themes.has(index) ? {
      ...theme,
      trendNote: `本期该主题收录 ${output.events.filter(event => event.themeKey === theme.themeKey).length} 个事件。`,
    } : theme)),
  };
}

function providerFailureCode(error) {
  if (error && error.code === 'ERR_AI_UNCONFIGURED') return 'ai_unconfigured';
  if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return 'provider_timeout';
  }
  if (error && ['length', 'max_tokens'].includes(error.finishReason)) return 'output_truncated';
  const statusCode = Number(error && error.statusCode);
  if (statusCode === 401 || statusCode === 403) return 'provider_auth_failed';
  if (statusCode === 429) return 'provider_rate_limited';
  if (statusCode >= 500) return 'provider_unavailable';
  return 'provider_error';
}

// Validation errors carry model-controlled paths; only their fixed rule text is safe to log.
function validationReasons(errors) {
  return [...new Set(errors.map(error => String(error)
    .split(': ')
    .pop()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40))
    .filter(Boolean))].slice(0, 5);
}

function logFallback(logger, issue, code, attempt, reasons = [], state = 'fallback') {
  if (typeof logger !== 'function') return;
  logger({
    event: `periodical_summary_${state}`,
    issueId: issue.issue.id,
    code,
    attempt,
    ...(reasons.length ? { reasons } : {}),
  });
}

function summaryFallbackLogLine(record) {
  const reasons = Array.isArray(record.reasons) && record.reasons.length
    ? ` reasons=${record.reasons.join(',')}`
    : '';
  return `[periodical-summary] issue=${record.issueId} state=${record.event === 'periodical_summary_partial' ? 'partial' : 'fallback'} code=${record.code} attempt=${record.attempt}${reasons}`;
}

async function summarizePeriodicalIssue(issue, { aiAdapter, beforeAttempt, logger } = {}) {
  if (issue && issue.issue && issue.issue.status === 'frozen') return issue;
  if (!issue || !Array.isArray(issue.events) || issue.events.length === 0) return issue;
  if (typeof aiAdapter !== 'function') return issue;
  const evidencePackage = createSummaryEvidencePackage(issue);
  let validationErrors = [];
  let rejected = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (typeof beforeAttempt === 'function'
      && await beforeAttempt(attempt + 1) === false) break;
    let response;
    try {
      response = await aiAdapter({
        schema: PERIODICAL_SUMMARY_JSON_SCHEMA,
        evidencePackage,
        validationErrors,
      });
    } catch (error) {
      logFallback(logger, issue, providerFailureCode(error), attempt + 1);
      return issue;
    }
    let output;
    try {
      output = JSON.parse(String(response && response.content || ''));
    } catch {
      validationErrors = ['root: expected valid JSON'];
      rejected = null;
      continue;
    }
    const errors = validateSummaryOutput(output, evidencePackage);
    if (!errors.length) return applyGeneratedSummary(issue, output, response);
    rejected = { output, response, errors };
    validationErrors = errors.slice(0, 24);
  }
  const restored = rejected && restoreUnsupportedText(issue, rejected.output, rejected.errors);
  if (restored) {
    logFallback(logger, issue, 'unsupported_text_restored', 2, validationReasons(rejected.errors), 'partial');
    return applyGeneratedSummary(issue, restored, rejected.response);
  }
  logFallback(logger, issue, 'invalid_model_output', 2, validationReasons(validationErrors));
  return issue;
}

module.exports = {
  PERIODICAL_SUMMARY_JSON_SCHEMA,
  SUMMARY_VERSION,
  computePeriodicalContentHash,
  summarizePeriodicalIssue,
  summaryFallbackLogLine,
};
