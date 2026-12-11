// Reads what she says while voice control is on, and finds the button, choice,
// or box she named. Pure functions, no browser APIs.
//
// She says the words she sees on the screen. Speech recognition mishears
// some words, more often for some accents, so a name can match with a word
// slightly off or a few words left out. A longer sentence that only contains
// a button's words (like "he hurt me" next to a "Hurt me" box) never matches.

export type VoiceAction = 'press' | 'check' | 'uncheck';

/** One way to read what she said, as the name of something on the page. */
export interface NameAttempt {
  words: string[];
  action: VoiceAction;
}

export type ScrollDirection = 'down' | 'up' | 'top' | 'bottom';

export type VoiceCommand =
  | { kind: 'help' }
  | { kind: 'hideHelp' }
  | { kind: 'stopListening' }
  | { kind: 'scroll'; direction: ScrollDirection }
  | { kind: 'showNumbers' }
  | { kind: 'hideNumbers' }
  | { kind: 'number'; n: number }
  // The name of something on the page, read the ways it could be meant, best first.
  | { kind: 'name'; attempts: NameAttempt[] };

/** Lowercase words without punctuation or accents, so "Next." and "next" read the same. */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/['’‘`]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const words = (text: string): string[] => {
  const normalized = normalize(text);
  return normalized ? normalized.split(' ') : [];
};

// Sounds she may make while thinking, which are never part of a name.
const FILLER = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm', 'please', 'okay', 'ok']);

// Fixed phrases, matched in full after filler words are dropped.
const PHRASES: [string[], VoiceCommand][] = [
  [['help', 'help me', 'what can i say', 'show help', 'show commands'], { kind: 'help' }],
  [['hide help', 'close help'], { kind: 'hideHelp' }],
  [
    ['stop listening', 'stop voice control', 'turn off voice control', 'turn voice control off', 'stop using voice'],
    { kind: 'stopListening' },
  ],
  [['scroll down', 'page down', 'go down', 'down'], { kind: 'scroll', direction: 'down' }],
  [['scroll up', 'page up', 'go up', 'up'], { kind: 'scroll', direction: 'up' }],
  [['scroll to the top', 'scroll to top', 'go to the top', 'go to top', 'top of the page', 'top'], { kind: 'scroll', direction: 'top' }],
  [
    ['scroll to the bottom', 'scroll to bottom', 'go to the bottom', 'go to bottom', 'bottom of the page', 'bottom'],
    { kind: 'scroll', direction: 'bottom' },
  ],
  [['show numbers', 'show the numbers', 'numbers', 'show number'], { kind: 'showNumbers' }],
  [['hide numbers', 'hide the numbers', 'cancel'], { kind: 'hideNumbers' }],
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

// Words that sound like a number and are heard in its place, used only while numbers show.
const SOUNDS_LIKE_NUMBER: Record<string, number> = { won: 1, to: 2, too: 2, for: 4, ate: 8 };

/** "7", "seven", "twenty one", or "number 7". Null if it isn't a number. */
export function readNumber(phrase: string, numbersShowing: boolean): number | null {
  let list = words(phrase).filter((word) => !FILLER.has(word));
  if (['number', 'press', 'click', 'choose', 'tap', 'pick'].includes(list[0])) list = list.slice(1);
  if (list[0] === 'number') list = list.slice(1);
  if (list.length === 1 && /^\d{1,3}$/.test(list[0])) return Number(list[0]);
  if (list.length === 1 && numbersShowing && list[0] in SOUNDS_LIKE_NUMBER) return SOUNDS_LIKE_NUMBER[list[0]];
  if (list.length === 0 || list.length > 2 || !list.every((word) => word in NUMBER_WORDS)) return null;
  const [first, second] = list.map((word) => NUMBER_WORDS[word]);
  if (second === undefined) return first;
  // "twenty one", not "one twenty".
  return first >= 20 && first % 10 === 0 && second < 10 ? first + second : null;
}

// Words that say what to do with the thing she names, said before its name.
const PRESS_WORDS = ['click on', 'click', 'press', 'tap on', 'tap', 'push', 'choose', 'pick', 'select', 'open', 'go to', 'go'];
const CHECK_WORDS = ['check', 'tick', 'mark'];
const UNCHECK_WORDS = ['uncheck', 'untick', 'unmark', 'clear', 'remove', 'take off', 'take away', 'unselect', 'deselect', 'cross off'];
// Said after a name, like "Next button".
const AFTER_WORDS = ['button', 'box', 'option', 'link', 'checkbox'];

function startsWith(list: string[], phrase: string): number {
  const lead = phrase.split(' ');
  return lead.every((word, i) => list[i] === word) ? lead.length : 0;
}

/** What she said, as a command or as the name of something on the page. */
export function readVoiceCommand(phrase: string, numbersShowing = false): VoiceCommand | null {
  const list = words(phrase).filter((word) => !FILLER.has(word));
  if (list.length === 0) return null;
  const joined = list.join(' ');

  for (const [phrases, command] of PHRASES) {
    if (phrases.includes(joined)) return command;
  }

  const n = readNumber(phrase, numbersShowing);
  if (n !== null) return { kind: 'number', n };

  // The whole phrase first, in case it is a name that starts with "check" or "open".
  const attempts: NameAttempt[] = [{ words: list, action: 'press' }];
  let rest = list;
  let action: VoiceAction = 'press';
  for (const [lead, leadAction] of [
    ...UNCHECK_WORDS.map((w) => [w, 'uncheck'] as const),
    ...CHECK_WORDS.map((w) => [w, 'check'] as const),
    ...PRESS_WORDS.map((w) => [w, 'press'] as const),
  ]) {
    const length = startsWith(rest, lead);
    if (length) {
      rest = rest.slice(length);
      action = leadAction;
      break;
    }
  }
  if (rest[0] === 'the') rest = rest.slice(1);
  if (rest.length > 1 && AFTER_WORDS.includes(rest[rest.length - 1])) rest = rest.slice(0, -1);
  if (rest.length > 0 && (rest.length !== list.length || action !== 'press')) attempts.push({ words: rest, action });
  return { kind: 'name', attempts };
}

// Small words that don't tell two names apart. A name is matched by its other words.
const SMALL_WORDS = new Set([
  'a', 'an', 'the', 'i', 'me', 'my', 'to', 'of', 'and', 'or', 'it', 'is', 'was', 'be', 'you', 'your',
  'this', 'that', 'in', 'on', 'at', 'for', 'with', 'did', 'do', 'does', 'how', 'what', 'who', 'when',
  'where', 'why', 'so', 'if', 'am', 'are', 'were', 'have', 'has', 'had', 'by', 'from', 'as', 'can',
  'could', 'would', 'will', 'about', 'we', 'us', 'our', 'they', 'them', 'not',
]);

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 3 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s')) return word.slice(0, -1);
  return word;
}

/** True if the two strings are at most one letter apart (added, dropped, or changed). */
function oneLetterApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** The same word, allowing for an ending ("hurts") or one letter misheard in a longer word. */
export function sameWord(said: string, name: string): boolean {
  if (said === name || stem(said) === stem(name)) return true;
  return Math.min(said.length, name.length) >= 5 && oneLetterApart(said, name);
}

/** Something on the page she could mean, by every name it goes by. */
export interface Candidate {
  names: string[];
  // Only the whole name, said exactly, presses it (Quick exit).
  exactOnly?: boolean;
  // Added to its score, for the choices in the list she just moved to.
  boost?: number;
  // How much of a name she must say for part of it to count. Defaults to half
  // of the words that tell it apart. Lower for the choices in the list she is in.
  minCoverage?: number;
}

/** How well what she said matches one name: 0 for no match, higher for closer. */
export function scoreName(said: string[], name: string, minCoverage = 0.5): number {
  const nameWords = words(name);
  if (nameWords.length === 0 || said.length === 0) return 0;
  if (said.join(' ') === nameWords.join(' ')) return 3;
  if (said.length === nameWords.length && said.every((word, i) => sameWord(word, nameWords[i]))) return 2;

  // Some of the name: every word she said is in it, in any order, and she
  // said at least half of the words that tell it apart.
  if (!said.every((word) => nameWords.some((nameWord) => sameWord(word, nameWord)))) return 0;
  const telling = nameWords.filter((word) => !SMALL_WORDS.has(word));
  if (telling.length === 0) return 0;
  const covered = telling.filter((nameWord) => said.some((word) => sameWord(word, nameWord))).length;
  const coverage = covered / telling.length;
  return covered > 0 && coverage >= minCoverage ? coverage : 0;
}

export type Match =
  | { kind: 'found'; index: number; action: VoiceAction }
  // Several match equally well. The indexes, in page order.
  | { kind: 'several'; indexes: number[]; action: VoiceAction }
  | { kind: 'none' };

/** The candidate she named. Each way of reading what she said is tried in turn. */
export function matchName(attempts: NameAttempt[], candidates: Candidate[]): Match {
  for (const { words: said, action } of attempts) {
    let best = 0;
    let indexes: number[] = [];
    candidates.forEach((candidate, index) => {
      const raw = Math.max(
        0,
        ...candidate.names.map((name) => {
          const score = scoreName(said, name, candidate.minCoverage);
          return candidate.exactOnly && score < 3 ? 0 : score;
        }),
      );
      if (raw === 0) return;
      const score = raw + (candidate.boost ?? 0);
      if (score > best + 1e-9) {
        best = score;
        indexes = [index];
      } else if (Math.abs(score - best) <= 1e-9) {
        indexes.push(index);
      }
    });
    if (indexes.length === 1) return { kind: 'found', index: indexes[0], action };
    if (indexes.length > 1) return { kind: 'several', indexes, action };
  }
  return { kind: 'none' };
}

export type GuideCommand = 'skip' | 'back' | 'repeat' | 'done' | 'yes' | 'no' | 'erase' | 'whatNow';

// Words for moving between questions in guided mode, matched in full.
const GUIDE_PHRASES: [string[], GuideCommand][] = [
  [['skip', 'skip it', 'skip this', 'skip this one', 'skip question', 'skip this question', 'next question', 'pass'], 'skip'],
  [['back', 'go back', 'previous', 'previous question', 'last question', 'question before', 'the question before'], 'back'],
  [['repeat', 'again', 'try again', 'say again', 'say that again', 'repeat that', 'repeat the question', 'what was the question'], 'repeat'],
  [['done', 'im done', 'i am done', 'finished', 'im finished', 'thats all', 'that is all', 'thats it', 'none', 'none of these', 'no more', 'nothing else', 'next'], 'done'],
  [['yes', 'yeah', 'yep', 'yes please', 'sure', 'ok', 'okay'], 'yes'],
  [['no', 'nope', 'nah', 'no thanks', 'no thank you', 'not now'], 'no'],
  // Takes back her last answer: the words just added to a box, or the box just checked.
  [
    [
      'erase', 'erase that', 'erase it', 'delete that', 'delete it', 'undo', 'undo that', 'take that back', 'take it back',
      'remove that', 'clear that', 'scratch that', 'thats wrong', 'thats not right', 'not that one', 'i didnt mean that',
      'i didnt mean to pick that', 'i didnt mean to pick that one', 'no wait', 'start over',
    ],
    'erase',
  ],
  [
    [
      'what now', 'what happens now', 'what next', 'whats next', 'what do i do now', 'what do i do', 'how do i go on',
      'how do i continue', 'where do i go', 'what do i say', 'i dont know what to say', 'im lost', 'im stuck',
    ],
    'whatNow',
  ],
];

/** A word for moving between questions, if that is all she said. */
export function readGuideCommand(phrase: string): GuideCommand | null {
  const joined = words(phrase).join(' ');
  if (!joined) return null;
  for (const [phrases, command] of GUIDE_PHRASES) {
    if (phrases.includes(joined)) return command;
  }
  return null;
}

/**
 * Whether a phrase said into a box is only a command, not an answer. Only
 * "skip", "go back", "try again", and "stop listening": a one-word answer
 * like "none" or "no" is a real answer in a box.
 */
export type BoxCommand = 'skip' | 'back' | 'repeat' | 'erase' | 'hold' | 'stop';

// A phrase made only of these words is about the form, not an answer:
// "wait, go back, that's not what I meant", "okay go back to the questions".
const CONTROL_WORDS = new Set([
  'wait', 'no', 'oops', 'sorry', 'ok', 'okay', 'go', 'back', 'to', 'the', 'previous', 'question', 'questions', 'last',
  'one', 'erase', 'delete', 'undo', 'remove', 'clear', 'scratch', 'that', 'it', 'this', 'thats', 'not', 'what', 'i',
  'meant', 'mean', 'didnt', 'wrong', 'never', 'mind', 'skip', 'please', 'start', 'over', 'again', 'um', 'uh', 'oh', 'actually',
]);
const ERASE_WORDS = ['erase', 'delete', 'undo', 'remove', 'clear', 'scratch', 'wrong', 'meant', 'mind', 'over'];

// Said to someone else in the room, or to buy time: not an answer.
const HOLD_STARTS = [
  'hold on', 'hang on', 'one second', 'one sec', 'one moment', 'just a second', 'just a sec', 'just a moment', 'just a minute',
  'wait a second', 'wait a sec', 'wait a minute', 'wait a moment', 'give me a second', 'give me a minute', 'give me a moment',
];

/**
 * A phrase said into a box that is about the form, not an answer: "skip",
 * "go back", "try again", "erase that", "hold on, someone's at the door",
 * "stop listening". A real answer, even a short one like "none" or "no",
 * goes into the box.
 */
export function readBoxCommand(phrase: string): BoxCommand | null {
  if (readVoiceCommand(phrase)?.kind === 'stopListening') return 'stop';
  const command = readGuideCommand(phrase);
  if (command === 'skip' || command === 'back' || command === 'repeat' || command === 'erase') return command;
  const list = words(phrase).filter((word) => !FILLER.has(word));
  if (list.length === 0) return null;
  const joined = list.join(' ');
  if (list.length <= 8 && HOLD_STARTS.some((lead) => joined === lead || joined.startsWith(`${lead} `))) return 'hold';
  if (!list.every((word) => CONTROL_WORDS.has(word))) return null;
  if (list.some((word) => ERASE_WORDS.includes(word))) return 'erase';
  if (list.includes('back') || list.includes('previous')) return 'back';
  if (list.includes('skip')) return 'skip';
  return null;
}

export function isBoxCommand(phrase: string): boolean {
  return readBoxCommand(phrase) !== null;
}

const QUESTION_STARTS = ['what', 'whats', 'how', 'why', 'who', 'where', 'which', 'is', 'are', 'does', 'do', 'can', 'could', 'should', 'would', 'will', 'explain', 'tell'];

/**
 * A question she asks, like "what does repeated harassment mean?". Never an
 * answer: asking about a choice must not pick it. Gives the words she asked
 * about, when it asks what something means.
 */
export function readQuestionAsked(phrase: string): { about: string } | null {
  const list = words(phrase).filter((word) => !FILLER.has(word));
  if (list.length < 2 || !QUESTION_STARTS.includes(list[0])) return null;
  const joined = list.join(' ');
  const meaning = joined.match(
    /^(?:what does|what do|whats|what is|what are|what do you mean by|can you explain|explain|tell me what|tell me about)\s+(.+?)(?:\s+(?:mean|means|meaning|is|are))?$/,
  );
  if (meaning) return { about: meaning[1].replace(/^(?:the|a|an)\s+/, '') };
  if (/\?\s*$/.test(phrase.trim()) || list.includes('mean') || list.includes('meaning')) return { about: '' };
  return null;
}

// The same answer in other words, for picking from a list: "my apartment" is
// home, "I don't know" is not sure, "yeah" is yes.
const SAME_MEANING: [RegExp, string][] = [
  [/\b(i dont know|dont know|no idea|unsure|im not sure|not really sure|i dont remember|dont remember)\b/g, 'not sure'],
  [/\b(yeah|yep|yup|correct|right)\b/g, 'yes'],
  [/\b(nope|nah)\b/g, 'no'],
  [/\b(myself|mine)\b/g, 'me'],
  [/\b(apartment|house|flat|condo|residence)\b/g, 'home'],
  [/\b(job|office|workplace)\b/g, 'work'],
  [/\b(college|campus|class|classes)\b/g, 'school'],
  [/\b(cell|cellphone|mobile)\b/g, 'phone'],
  [/\b(internet|instagram|facebook|snapchat|tiktok|social media|email|emailed|dm|dms)\b/g, 'online'],
  [/\b(kid|kids|son|daughter|children)\b/g, 'child'],
];

export function sameMeaning(phrase: string): string {
  let text = normalize(phrase);
  for (const [pattern, word] of SAME_MEANING) text = text.replace(pattern, word);
  return text;
}

/** Several choice numbers said at once: "two and nine", "1, 3 and 5". Null otherwise. */
export function readNumberList(phrase: string): number[] | null {
  const list = words(phrase).filter((word) => !FILLER.has(word) && word !== 'and' && word !== 'number' && word !== 'numbers');
  if (list.length < 2) return null;
  const numbers = list.map((word) => (/^\d{1,2}$/.test(word) ? Number(word) : (NUMBER_WORDS[word] ?? null)));
  return numbers.every((n): n is number => n !== null && n > 0) ? numbers : null;
}

const DONE_WORDS = new Set(['ok', 'okay', 'so', 'thats', 'that', 'is', 'it', 'all', 'done', 'im', 'i', 'am', 'finished', 'everything', 'nothing', 'else', 'no', 'more', 'next', 'yes', 'yeah']);

/** "Okay, that's it, done": finished with check boxes, said in a sentence. */
export function isDoneWithin(phrase: string): boolean {
  const list = words(phrase).filter((word) => !FILLER.has(word));
  const says = list.some((word) => ['done', 'finished', 'everything'].includes(word)) || /\bthats (it|all)\b/.test(list.join(' '));
  return says && list.every((word) => DONE_WORDS.has(word));
}

/** A number said in words or digits, anywhere in a phrase: "he's about forty" is 40. */
export function readNumberWithin(phrase: string): number | null {
  const list = words(phrase);
  for (let i = 0; i < list.length; i++) {
    if (/^\d+$/.test(list[i])) return Number(list[i]);
    const first = NUMBER_WORDS[list[i]];
    if (first === undefined) continue;
    const second = NUMBER_WORDS[list[i + 1]];
    return first >= 20 && first % 10 === 0 && second !== undefined && second < 10 ? first + second : first;
  }
  return null;
}

// Words that say when something happened.
const TIME_WORDS =
  /\b(\d+|today|yesterday|tonight|ago|recently|day|days|week|weeks|weekend|month|months|year|years|morning|afternoon|evening|night|nights|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december|spring|summer|autumn|winter|christmas|thanksgiving|easter|halloween|holiday|holidays|birthday)\b/;

/**
 * Whether a phrase sounds like a time, like "last week" or "the night before
 * Christmas". Other talk (someone else in the room) never goes into the
 * "about when" box.
 */
export function soundsLikeWhen(phrase: string): boolean {
  return TIME_WORDS.test(normalize(phrase));
}

// ---------------------------------------------------------------------------
// Answers said in a sentence, in guided mode: "I'm here about stalking",
// "it's not stalking, it's harassment", "yeah, let's add one".

const NEGATIONS = new Set([
  'not', 'no', 'never', 'dont', 'didnt', 'doesnt', 'isnt', 'wasnt', 'arent', 'werent', 'cant', 'wont', 'nobody', 'nothing',
]);

// Words that say little about which choice she means, on top of SMALL_WORDS.
const VAGUE_WORDS = new Set(['like', 'these', 'one', 'or', 'some', 'something', 'thing', 'things', 'just', 'really', 'very']);

/** Same word, also allowing a shared start ("harass" and "harassment"). For picking among a few choices. */
function looselySameWord(said: string, name: string): boolean {
  return sameWord(said, name) || (Math.min(said.length, name.length) >= 5 && said.slice(0, 5) === name.slice(0, 5));
}

/** True if a "not" (or the like) comes just before this word. */
// Words that start a new part of a sentence: a "not" before them doesn't reach past.
const NEW_PART = new Set(['its', 'it', 'is', 'was', 'but', 'and', 'so', 'then', 'because']);

/**
 * True if a "not" (or the like) comes up to three words before this one, in
 * the same part of the sentence: "it wasn't at my home", but not "harassment"
 * in "it's not stalking, it's harassment".
 */
function negatedAt(list: string[], index: number): boolean {
  for (let back = 1; back <= 3; back++) {
    const word = list[index - back];
    if (word === undefined || NEW_PART.has(word)) return false;
    if (NEGATIONS.has(word)) return true;
  }
  return false;
}

/** The same word or the same word with another ending, not just a similar-looking one. */
function exactlySameWord(said: string, name: string): boolean {
  return said === name || stem(said) === stem(name);
}

export type ChoicePick =
  | { kind: 'one'; index: number }
  // More than one choice fits about as well: ask which one she means.
  | { kind: 'several'; indexes: number[] }
  | { kind: 'none' };

/**
 * The choice a sentence mentions, for picking one from a list: "I'm seeking
 * stalking" is "Stalking". A choice counts by its telling words, so "domestic
 * violence" is "Domestic or family violence". A word after "not" doesn't
 * count, unless the choice says "not" too ("I'm not sure" is "Not sure").
 */
export function pickMentionedChoice(phrase: string, names: string[]): ChoicePick {
  const said = words(phrase).filter((word) => !FILLER.has(word));
  if (said.length === 0) return { kind: 'none' };

  const scored = names.map((name, index) => {
    const nameWords = words(name);
    const all = nameWords.map((word, at) => ({ word, negated: negatedAt(nameWords, at) }));
    const tellingOnly = all.filter(({ word }) => !SMALL_WORDS.has(word) && !VAGUE_WORDS.has(word) && !NEGATIONS.has(word));
    // A choice of only small words, like "Me", is matched by them.
    const telling = tellingOnly.length > 0 ? tellingOnly : all.filter(({ word }) => !NEGATIONS.has(word));
    const hits = telling.filter(({ word, negated }) =>
      said.some((saidWord, at) => looselySameWord(saidWord, word) && negatedAt(said, at) === negated),
    );
    const matchedWords = hits.map(({ word }) => word);
    // At least one word said as it is in the choice, not just a similar-looking word.
    const exact = hits.some(({ word }) => said.some((saidWord) => exactlySameWord(saidWord, word)));
    const coverage = telling.length ? matchedWords.length / telling.length : 0;
    return { index, words: matchedWords, matched: matchedWords.length, coverage, sure: exact || coverage >= 0.5 };
  });

  // A single look-alike word ("lives" for "lived together") isn't enough.
  const found = scored.filter((choice) => choice.matched > 0 && choice.sure).sort((a, b) => b.coverage - a.coverage);
  if (found.length === 0) return { kind: 'none' };
  if (found.length === 1) return { kind: 'one', index: found[0].index };
  // A word she said that only one of the choices has decides it: "a new
  // protection order" is "Ask for a new protection order", not "I already
  // have a protection order".
  const allWords = names.map((name) => words(name));
  const decided = found.filter((choice) =>
    choice.words.some((word) => allWords.every((other, i) => i === choice.index || !other.some((w) => looselySameWord(w, word)))),
  );
  if (decided.length === 1) return { kind: 'one', index: decided[0].index };
  // Otherwise only a clear lead decides it, not a near tie on the same words.
  const [best, next] = found;
  if (best.coverage >= 0.5 && best.coverage - next.coverage >= 0.3) return { kind: 'one', index: best.index };
  return { kind: 'several', indexes: found.slice(0, 3).map((choice) => choice.index) };
}

/**
 * The check boxes a sentence names in full, for "What did the person do?":
 * "he threatened to hurt me" is only "Threatened to hurt me", not also "Hurt
 * me", and "he didn't hurt me" is none. Stricter than picking from a list,
 * since a wrong check mark on a sworn form is serious.
 */
export function namedInFull(phrase: string, names: string[]): number[] {
  const said = words(phrase).filter((word) => !FILLER.has(word));
  const spans: { index: number; start: number; end: number; negated: boolean }[] = [];
  names.forEach((name, index) => {
    const nameWords = words(name);
    if (nameWords.length === 0) return;
    for (let start = 0; start + nameWords.length <= said.length; start++) {
      if (nameWords.every((word, i) => sameWord(said[start + i], word))) {
        spans.push({ index, start, end: start + nameWords.length, negated: negatedInClause(said, start) });
        break;
      }
    }
  });
  // A name inside a longer one she said ("hurt me" in "threatened to hurt
  // me") is part of that one, even when that one has a "not".
  return spans
    .filter(
      (span) =>
        !spans.some(
          (other) => other !== span && other.start <= span.start && other.end >= span.end && other.end - other.start > span.end - span.start,
        ),
    )
    .filter((span) => !span.negated)
    .map((span) => span.index);
}

// Words that start a new part of a sentence, so a "not" before them doesn't reach past.
const CLAUSE_BREAKS = new Set(['and', 'but', 'then', 'so', 'because', 'also', 'after', 'before', 'when']);

/** True if a "not" comes earlier in the same part of the sentence. */
function negatedInClause(list: string[], index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    if (CLAUSE_BREAKS.has(list[i])) return false;
    if (NEGATIONS.has(list[i])) return true;
  }
  return false;
}

const YES_STARTS = ['yes', 'yeah', 'yep', 'yup', 'sure', 'of course', 'i do', 'i would', 'lets', 'please do', 'go ahead'];
const NO_STARTS = ['no', 'nope', 'not now', 'not yet', 'i dont', 'i do not', 'im done', 'that is all', 'thats all', 'nothing else'];

/** Yes or no at the start of a sentence: "yeah, let's add one", "no, I'm done". */
export function readYesNoWithin(phrase: string): 'yes' | 'no' | null {
  const joined = words(phrase).filter((word) => !FILLER.has(word)).join(' ');
  if (!joined) return null;
  const startsWith = (lead: string) => joined === lead || joined.startsWith(`${lead} `);
  // "No" first: "I don't" starts with "I do".
  if (NO_STARTS.some(startsWith)) return 'no';
  if (YES_STARTS.some(startsWith)) return 'yes';
  return null;
}

/** "Can we skip this one?" or "go back to the last one", said in a sentence. Never in a box. */
export function readMoveWithin(phrase: string): 'skip' | 'back' | null {
  const joined = ` ${words(phrase).join(' ')} `;
  if (/ (skip|pass on) /.test(joined) && !/ (dont|do not|not) skip /.test(joined)) return 'skip';
  if (/ (go back|previous question|last question|question before) /.test(joined)) return 'back';
  return null;
}

// Words that often come before a time but aren't part of it.
const WHEN_LEAD_INS = /^(?:(?:i think|i believe|maybe|probably|so|well)\s+)*(?:it|this|that)\s+(?:happened|was)\s+/i;

/** "It happened last week" is "last week", for the "about when" box. */
export function trimWhen(text: string): string {
  return text.trim().replace(WHEN_LEAD_INS, '').replace(/[.!?]+$/, '');
}
