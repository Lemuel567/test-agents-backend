// Runs once while the container is built. Node keeps what it compiles here, so that the server and each check start faster later on.
import 'pg';
import '../src/app.js';
import '../src/db.js';
import '../src/queue.js';
import { Project } from '../src/engine/project.js';
import { scanApp } from '../src/engine/scan.js';
import { runJob } from '../src/job.js';

// SENTINEL's own code has no page made with React and TypeScript. The parts that read those are the largest, so they get a turn too.
const PAGE = `import { useEffect, useState } from 'react';
type Item = { id: number; name: string };
export function List({ shop }: { shop: string }) {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    fetch('/api/items?shop=' + shop).then((answer) => answer.json()).then(setItems);
  }, []);
  return <ul>{items.map((item) => <li key={item.id}><img src={'/' + item.id + '.png'} /><a href="#" onClick={() => alert(item.name)}>{item.name}</a></li>)}</ul>;
}
`;
const { app } = await runJob({ folder: 'src', name: 'SENTINEL' }, { online: false });
const { hits } = await scanApp({ project: new Project({ name: 'page', origin: 'zip', texts: [{ path: 'list.tsx', text: PAGE }], assets: [] }) }, { online: false });
if (!hits.some((hit) => hit.rule === 'image-no-alt')) throw new Error('The page was not read completely.');
console.log(`Checked ${app.files} files and a page.`);
process.exit(0);
