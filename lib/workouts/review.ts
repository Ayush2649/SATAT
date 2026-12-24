/** Orbit's written review, split into headed sections for reading. */
export interface ReviewSection {
  title: string;
  lines: { text: string; bullet: boolean }[];
}

const plain = (s: string) => s.replace(/\*\*|__/g, "").replace(/(^|\s)\*(\S[^*]*)\*/g, "$1$2").trim();

/** Nothing is dropped: text before the first heading becomes an untitled section. */
export function reviewSections(report: string | undefined): ReviewSection[] {
  const sections: ReviewSection[] = [];
  for (const raw of (report ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // "1. **Overall Performance** – text", "**Next Session Tip:** text" or "## Heading"
    const bold = line.match(/^(?:\d+[.)]\s*)?\*\*([^*]{2,60})\*\*\s*[:–—-]?\s*(.*)$/);
    const hash = bold ? null : line.match(/^#{1,4}\s+(.*)$/);
    if (bold || hash) {
      const title = plain((bold ? bold[1] : hash![1]).replace(/^\d+[.)]\s*/, "")).replace(/\s*[:–—-]$/, "");
      const rest = bold ? plain(bold[2]) : "";
      sections.push({ title, lines: rest ? [{ text: rest, bullet: false }] : [] });
      continue;
    }
    const bullet = /^[-•*]\s+/.test(line);
    const text = plain(line.replace(/^[-•*]\s+/, ""));
    if (!text) continue;
    if (sections.length === 0) sections.push({ title: "", lines: [] });
    sections[sections.length - 1].lines.push({ text, bullet });
  }
  return sections.filter((s) => s.title || s.lines.length > 0);
}

/** The review's first real sentence, for the closed card. */
export function reviewPreview(report: string | undefined): string {
  for (const s of reviewSections(report)) if (s.lines[0]) return s.lines[0].text;
  return "";
}
