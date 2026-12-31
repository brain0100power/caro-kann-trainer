import { buildGraph, RepertoireError } from '../src/repertoire/graph';
import { repertoireSpec } from '../src/repertoire/index';

try {
  const graph = buildGraph(repertoireSpec);
  console.log(`Repertoire ${graph.version}: ${graph.nodes.size} positions, ${graph.decisionsById.size} Black decisions`);
  for (const v of graph.variations) console.log(`  ${v.name}: ${v.positions.length}`);
} catch (e) {
  if (!(e instanceof RepertoireError)) throw e;
  console.error(e.message);
  process.exit(1);
}
