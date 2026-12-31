import { LearnView } from './features/learn/LearnView';
import { buildGraph } from './repertoire/graph';
import { repertoireSpec } from './repertoire/index';

const graph = buildGraph(repertoireSpec);

export function App() {
  return (
    <>
      <header className="app-header">
        <h1>Caro-Kann Trainer</h1>
        <span className="mode">Learn</span>
      </header>
      <LearnView graph={graph} />
    </>
  );
}
