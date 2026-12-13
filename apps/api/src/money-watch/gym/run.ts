/**
 * The money-watch training gym from the command line:
 *   npm run ai:gym                         — baselines on 200 dev episodes
 *   npm run ai:gym -- --split train -n 500 — on the train seeds (tune RULES here, report on dev)
 *   npm run ai:gym -- --llm -n 10          — also let Claude audit 10 episodes through the read tools
 *                                            (needs ANTHROPIC_API_KEY; every episode is a paid request)
 * No database is touched: the books are synthetic.
 */
import { AnthropicAiEngine } from '../../ai/ai.engine';
import { loadEnv } from '../../config/env';
import { AGENT_SYSTEM, inspectionTools, POLICIES, type Policy } from './env';
import type { Claim } from './evaluator';
import { runGym } from './report';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function llmPolicy(): Policy {
  const env = loadEnv();
  if (!env.ANTHROPIC_API_KEY) throw new Error('--llm needs ANTHROPIC_API_KEY in apps/api/.env');
  const engine = new AnthropicAiEngine(env.ANTHROPIC_API_KEY, env.AI_MODEL);
  return async (e) => {
    let steps = 0;
    let claims: Claim[] = [];
    const tools = inspectionTools(
      e.books,
      () => steps++,
      (c) => (claims = c),
    );
    await engine.agent({ system: AGENT_SYSTEM, messages: [{ role: 'user', content: 'Проверь книги этого месяца.' }], tools, effort: 'medium' });
    return { claims, steps };
  };
}

async function main() {
  const split = arg('--split') === 'train' ? 'train' : 'dev';
  const episodes = Number(arg('-n') ?? (process.argv.includes('--llm') ? 10 : 200));
  const policies: Record<string, Policy> = { ...POLICIES };
  if (process.argv.includes('--llm')) policies.llm = llmPolicy();
  const report = await runGym(policies, split, episodes);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7);
  console.log(`money-watch gym · ${report.split} · seeds ${report.seeds.join('–')} · ${episodes} episodes\n`);
  console.log('policy       precision  recall      F1   reward  clean');
  for (const r of report.rows) {
    console.log(
      `${r.policy.padEnd(12)} ${pct(r.precision)} ${pct(r.recall)} ${pct(r.f1)}  ${r.reward.toFixed(3).padStart(6)}  ${r.cleanReward === null ? '   —' : r.cleanReward.toFixed(2).padStart(5)}`,
    );
  }
  const det = report.byType.detector;
  console.log('\ndetector recall by type:');
  for (const [type, v] of Object.entries(det)) if (v.total) console.log(`  ${type.padEnd(22)} ${v.found}/${v.total}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
