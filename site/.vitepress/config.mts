import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { withMermaid } from 'vitepress-plugin-mermaid';

// The pages live outside this folder, so tell the bundler where their packages are.
const require = createRequire(import.meta.url);
const packageDir = (name: string) => dirname(require.resolve(`${name}/package.json`));

export default withMermaid({
  title: 'Timetable generator',
  description: 'University timetables and exam schedules',
  base: '/timetable-pilot/',
  srcDir: '../docs',
  // Working files that are not pages: templates and the generic blueprint.
  srcExclude: ['templates/**', 'blueprint.md'],
  rewrites: { ':dir/README.md': ':dir/index.md' },
  ignoreDeadLinks: [/^\/timetable-pilot\/c4\//],
  vite: {
    resolve: { alias: [{ find: /^vue$/, replacement: `${packageDir('vue')}/dist/vue.runtime.esm-bundler.js` }, { find: /^vue\/server-renderer$/, replacement: `${packageDir('vue')}/server-renderer/index.mjs` }] },
    server: { fs: { allow: ['..'] } },
  },
  themeConfig: {
    search: { provider: 'local' },
    nav: [
      { text: 'Architecture model', link: 'https://useyouractive.github.io/timetable-pilot/c4/' },
      { text: 'GitHub', link: 'https://github.com/UseYourActive/timetable-pilot' },
    ],
    sidebar: [
      { text: 'Project', items: [{ text: 'Overview', link: '/' }, { text: 'Annotation', link: '/annotation' }, { text: 'Specification', link: '/spec' }, { text: 'Input data', link: '/data-dictionary' }, { text: 'Official timetables', link: '/reference/' }, { text: 'Official exam schedules', link: '/reference/exam-findings' }, { text: 'Open questions', link: '/open-questions' }, { text: 'Lessons', link: '/lessons' }, { text: 'Pilot history', link: '/history/pilot-progress' }, { text: 'Planning process', link: '/process/' }] },
      { text: 'Architecture', items: [{ text: 'Overview', link: '/architecture/' }, { text: 'Flows and states', link: '/architecture/flows' }, { text: 'Database', link: '/architecture/database' }] },
      { text: 'Records', items: [{ text: 'Decisions', link: '/decisions/' }, { text: 'Quality targets', link: '/quality/' }] },
      { text: 'Agents', items: [{ text: 'How they work', link: '/agents/' }, { text: 'Setup', link: '/agents/setup' }] },
    ],
  },
});
