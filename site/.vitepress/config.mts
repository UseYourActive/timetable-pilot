import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { withMermaid } from 'vitepress-plugin-mermaid';
import { NOT_PAGES, repositoryPages } from '../links.mjs';

// The pages live outside this folder, so tell the bundler where their packages are.
const require = createRequire(import.meta.url);
const packageDir = (name: string) => dirname(require.resolve(`${name}/package.json`));

export default withMermaid({
  title: 'Timetable generator',
  description: 'University timetables and exam schedules',
  base: '/timetable-pilot/',
  srcDir: '../docs',
  // Working files that are not pages: templates, the single lessons (all-lessons.md shows them) and the generic blueprint.
  srcExclude: NOT_PAGES,
  markdown: { config: repositoryPages },
  rewrites: { ':dir/README.md': ':dir/index.md' },
  ignoreDeadLinks: [/^\/timetable-pilot\/c4\//],
  vite: {
    resolve: { alias: [{ find: /^vue$/, replacement: `${packageDir('vue')}/dist/vue.runtime.esm-bundler.js` }, { find: /^vue\/server-renderer$/, replacement: `${packageDir('vue')}/server-renderer/index.mjs` }] },
    server: { fs: { allow: ['..'] } },
  },
  themeConfig: {
    search: { provider: 'local' },
    nav: [
      { text: 'Is it running?', link: '/health' },
      { text: 'Status', link: '/status' },
      { text: 'Thesis', link: '/thesis' },
      { text: 'Architecture model', link: 'https://useyouractive.github.io/timetable-pilot/c4/' },
      { text: 'GitHub', link: 'https://github.com/UseYourActive/timetable-pilot' },
    ],
    outline: [2, 3],
    sidebar: [
      { text: 'Start here', items: [{ text: 'Overview', link: '/' }, { text: 'Project status', link: '/status' }, { text: 'Is everything running?', link: '/health' }, { text: 'Times of the pipelines', link: '/pipelines' }, { text: 'Thesis', link: '/thesis' }, { text: 'What must be delivered', link: '/annotation' }, { text: 'Open questions', link: '/open-questions' }] },
      { text: 'Planning', items: [{ text: 'How a timetable is made', link: '/process/' }, { text: 'Rules for timetables', link: '/spec' }, { text: 'Rules for exams', link: '/specs/exams/exam-planning' }, { text: 'Input data', link: '/data-dictionary' }] },
      { text: 'How the university does it', collapsed: true, items: [{ text: 'Official timetables', link: '/reference/' }, { text: 'What the timetables say', link: '/reference/umo-findings' }, { text: 'What the exam schedules say', link: '/reference/exam-findings' }] },
      { text: 'Architecture', items: [{ text: 'Overview', link: '/architecture/' }, { text: 'arc42 chapters', collapsed: true, items: [{ text: '1. Goals', link: '/architecture/01-goals' }, { text: '2. Constraints', link: '/architecture/02-constraints' }, { text: '3. Context', link: '/architecture/03-context' }, { text: '4. Solution strategy', link: '/architecture/04-solution-strategy' }, { text: '5. Building blocks', link: '/architecture/05-building-blocks' }, { text: '6. Runtime', link: '/architecture/06-runtime' }, { text: '7. Deployment', link: '/architecture/07-deployment' }, { text: '8. Cross-cutting concepts', link: '/architecture/08-concepts' }, { text: '11. Risks', link: '/architecture/11-risks' }, { text: '12. Glossary', link: '/architecture/12-glossary' }] }, { text: 'Flows and states', link: '/architecture/flows' }, { text: 'Database', link: '/architecture/database' }, { text: 'Decisions', link: '/decisions/' }, { text: 'Quality targets', link: '/quality/' }, { text: 'Design of the client', link: '/design' }] },
      { text: 'How it is built', items: [{ text: 'Agents', link: '/agents/' }, { text: 'Work of the agents', link: '/agents/work' }, { text: 'Setup', link: '/agents/setup' }, { text: 'Workspace of an agent', link: '/agents/workspace' }, { text: 'Tests of the agents', link: '/agents/evaluation' }, { text: 'Lessons', link: '/all-lessons' }, { text: 'History of the pilot', link: '/history/pilot-progress' }] },
    ],
  },
});
