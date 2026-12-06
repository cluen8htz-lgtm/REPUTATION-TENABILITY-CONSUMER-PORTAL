/**
 * extract-part1.ts — dumps the rule text that Attorney Review Packet Part 1 shows (billing-error and repossession
 * rules, FCBA deadlines) from the code as it stands, so refresh-part1.py can bring the packet up to date.
 *
 *   npx tsx scripts/review/extract-part1.ts > part1.json
 *   python3 scripts/review/refresh-part1.py part1.json docs/Attorney-Review-Packet.docx
 */
import { FCBA_DEADLINES, FCBA_RULES } from "../../contracts/fcba";
import { REPO_RULES } from "../../contracts/repo";

console.log(JSON.stringify({
  fcba: FCBA_RULES.map((r) => ({ id: r.id, statute: r.statute, condition: r.condition, annotation: r.annotation, mark: `${r.mark} at ${r.markTarget}` })),
  repo: REPO_RULES.map((r) => ({ id: r.id, statute: r.statute, condition: r.condition, annotation: r.annotation })),
  deadlines: FCBA_DEADLINES,
}, null, 2));
