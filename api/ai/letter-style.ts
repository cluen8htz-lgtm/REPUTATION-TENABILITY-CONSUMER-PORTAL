/**
 * Writing rules added to every AI letter-drafting prompt so drafts read like a person wrote them
 * (adapted from the humanizer skill in .claude/skills/humanizer).
 */
export const LETTER_STYLE = [
  "Style: write the way a careful person writes a formal letter.",
  "Do not use em dashes or en dashes to join clauses; use a period, comma, colon or parentheses. Keep en dashes only inside section ranges such as §§ 1692d–g.",
  "State each point directly. No \"not X, but Y\" contrasts unless the reader actually believes X, no one-line closing sentences that repeat a point, and no lists of three added only for rhythm.",
  "No filler or chatbot phrasing: no \"I hope this letter finds you well\", \"I am writing to\", \"please do not hesitate\", \"rest assured\" or \"thank you for your prompt attention\".",
  "Avoid stock AI words: crucial, pivotal, additionally, furthermore, moreover, ensure, robust, comprehensive, meticulous, underscore, highlight, leverage, navigate, delve.",
  "No markdown, bold, emoji or decorative headings. Short headings in capitals are fine where a formal letter uses them.",
].join(" ");
