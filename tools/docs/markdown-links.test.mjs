import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchors, check, checkExternal, links, markdownFiles, slug } from './markdown-links.mjs';

const repo = (files, folders = []) => [(path) => files[path] ?? null, (path) => folders.includes(path)];

test('headings get the anchors of GitHub', () => {
  assert.equal(slug('The `planning-finished` event'), 'the-planning-finished-event');
  assert.equal(slug('Moving a class by hand (F2, F15)'), 'moving-a-class-by-hand-f2-f15');
  assert.equal(slug('1. A ticket first'), '1-a-ticket-first');
  assert.equal(slug('Проверка на [връзки](x.md)'), 'проверка-на-връзки');
  assert.equal(slug('Tags <b>left</b> out, even nested <<b>script>'), 'tags-left-out-even-nested-script');
  assert.deepEqual([...anchors('# A\n## B\n## B\n```\n# not a heading\n```\n<a id="x"></a>')], ['a', 'b', 'b-1', 'x']);
});

test('links in code are no links', () => {
  assert.deepEqual(links('[a](a.md) `[b](b.md)` <img src="c.png">\n[d]: d.md\n```\n[e](e.md)\n```\n<!-- [f](f.md) --> <https://example.org>'),
    ['a.md', 'd.md', 'c.png', 'https://example.org']);
});

test('the link check fails for a missing page and for a missing heading in our own documents', () => {
  const [read, isDir] = repo({
    'README.md': '# Start\n[docs](docs/index.md#where-to-read-on) [gone](docs/gone.md) [no heading](docs/index.md#nothing)'
      + ' [folder](docs) [licence](LICENSE) [own](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/index.md#nope)'
      + ' [self](#start) [line](LICENSE#L3) [template](https://github.com/x/{repo}) [site](https://example.org/a)',
    'docs/index.md': '# Index\n## Where to read on\n[up](../README.md#start) [outside](../../x.md)',
    'docs/README.md': '# Docs',
    LICENSE: 'MIT',
  }, ['docs']);
  const { broken, external } = check(['README.md', 'docs/index.md'], read, isDir);
  assert.deepEqual(broken, [
    'README.md: docs/gone.md does not exist',
    'README.md: docs/index.md#nothing has no such heading',
    'README.md: https://github.com/UseYourActive/timetable-pilot/blob/main/docs/index.md#nope has no such heading',
    'docs/index.md: ../../x.md points outside the repository',
  ]);
  assert.deepEqual([...external], [['https://example.org/a', ['README.md']]]);
});

test('other sites fail only when they answer not found twice, and an outage is reported only', async () => {
  const answers = { 'https://a.org': [200], 'https://b.org': [404], 'https://c.org': [503], 'https://d.org': [429], 'https://e.org': [410],
    'https://g.org': [404, 200] };
  const get = async (url) => {
    if (url === 'https://f.org') throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    return answers[url].length > 1 ? answers[url].shift() : answers[url][0];
  };
  const external = new Map(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s) => [`https://${s}.org`, ['README.md']]));
  const { broken, unreachable } = await checkExternal(external, get, 1);
  assert.deepEqual(broken, ['README.md: https://b.org answers 404', 'README.md: https://e.org answers 410']);
  assert.deepEqual(unreachable, ['README.md: https://c.org answers 503', 'README.md: https://d.org answers 429', 'README.md: https://f.org answers ENOTFOUND']);
});

test('the documentation of the repository is checked, the thesis chapters and test fixtures are not', () => {
  const files = markdownFiles();
  for (const file of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/index.md', 'AGENTS.md']) assert.ok(files.includes(file), file);
  assert.ok(!files.some((file) => file.startsWith('thesis/chapters/') || file.includes('/fixtures/')));
});
