/** How Orbit says a finished reply: a word at a time, with a breath between sentences. */
export interface SpeechStep {
  /** How much of the reply is on screen after this step. */
  end: number;
  /** Milliseconds to wait before it. */
  wait: number;
}

const WORD_MS = 65;
const SENTENCE_MS = 260;
const LINE_MS = 180;
/** A long reply is said faster, so nobody waits longer than this. */
export const MAX_SPEECH_MS = 6000;

/** A list mark, heading mark or quote mark always arrives together with its first word. */
const LINE_START = /^\s*(?:(?:[-*+•]|\d+[.)]|#{1,6}|>)\s+(?:\[[ xX]\]\s+)?)?/;
/**
 * One thing to say. Bold, italic, code and links arrive whole, so their marks are never seen half-typed.
 * Bold also brings the next word, because a line of only bold text is drawn as a heading.
 */
const WORD = /(?:\*\*[^*\n]+\*\*\S*(?:[ \t]+\S+)?|\*[^*\s][^*\n]*\*\S*|`[^`\n]+`\S*|\[[^\]\n]+\]\([^)\n]+\)\S*|\S+)\s*/g;

export function speechSteps(text: string): SpeechStep[] {
  const steps: SpeechStep[] = [];
  let at = 0;
  let pause = 0;
  let inCode = false;
  let blockEnd: number | null = null;
  const say = (end: number, wait: number) => { steps.push({ end, wait: wait + pause }); pause = 0; };

  for (const line of text.split(/(?<=\n)/)) {
    const start = at;
    at += line.length;
    const fence = line.trim().startsWith("```");
    // Tables and code are drawn whole.
    if (inCode || fence || line.includes("|")) {
      if (fence) inCode = !inCode;
      blockEnd = at;
      continue;
    }
    if (blockEnd !== null) { say(blockEnd, LINE_MS); blockEnd = null; pause = LINE_MS; }
    if (!line.trim()) { pause = Math.max(pause, LINE_MS); continue; }

    const lead = LINE_START.exec(line)?.[0].length ?? 0;
    for (const match of Array.from(line.slice(lead).matchAll(WORD))) {
      const said = match[0];
      say(start + lead + match.index! + said.length, WORD_MS);
      if (/[.!?…]["”')*]*\s*$/.test(said)) pause = SENTENCE_MS;
    }
    pause = Math.max(pause, LINE_MS);
  }
  if (blockEnd !== null) say(blockEnd, LINE_MS);
  if (steps.length) steps[steps.length - 1].end = text.length;

  const total = steps.reduce((sum, s) => sum + s.wait, 0);
  const pace = total > MAX_SPEECH_MS ? MAX_SPEECH_MS / total : 1;
  return steps.map((s) => ({ ...s, wait: s.wait * pace }));
}
