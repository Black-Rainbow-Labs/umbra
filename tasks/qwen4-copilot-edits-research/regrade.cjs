/*
 * task-3295: regrades every saved edit-test result with the current grader and prints one table row per run:
 * how many edits were applied, and how many came back unchanged, not applied, or only partly applied.
 * usage: node regrade.cjs [results dir]
 */
const fs = require('fs');
const path = require('path');
const { SCENARIOS, grade, copyStats } = require('./edit-test.cjs');
const DIR = process.argv[2] || path.join(__dirname, 'results');

/**
 * Finds the edit spec for a saved row by its scenario id and the user's message.
 * @param row - a saved result row with scenario and say
 */
function findEdit(row) { return SCENARIOS.find((s) => s.id === row.scenario).edits.find((e) => e.say === row.say); }

/** Regrades each results file and prints the counts per verdict, plus the counts per scenario. */
function main() {
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).sort()) {
    const r = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    const rows = r.rows.filter((x) => x.say);
    const tally = {}; const perScenario = {}; let pre = 0; let sh = 0;
    for (const row of rows) {
      const g = grade(row.prompt, findEdit(row), row.prevPrompt);
      tally[g.verdict] = (tally[g.verdict] || 0) + 1;
      const c = copyStats(row.prompt, row.prevPrompt); pre += c.prefixWords; sh += c.shared5;
      const k = `${row.scenario}:${row.say.slice(0, 12)}`;
      perScenario[k] = perScenario[k] || { ok: 0, n: 0 }; perScenario[k].n++; if (g.verdict === 'APPLIED') perScenario[k].ok++;
    }
    const ok = tally.APPLIED || 0;
    console.log(`${f.padEnd(28)} applied ${ok}/${rows.length} (${Math.round((100 * ok) / rows.length)}%)  copied: ${(pre / rows.length).toFixed(1)} leading words, ${Math.round((100 * sh) / rows.length)}% of 5 word runs  ${JSON.stringify(tally)}`);
    console.log(`   ${Object.entries(perScenario).map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(' | ')}`);
  }
}

main();
