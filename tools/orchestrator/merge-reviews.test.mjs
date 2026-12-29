import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filesOf, joinedLines, joinedText, mergeOf, mergeOnlyBringsMain, onlyBringsMain, reviewsOf, textOf } from './merge-reviews.mjs';

const FILE = '100644';
const SCRIPT = '100755';
const LINK = '120000';

/** The files of a commit from `{ path: sha }` or `{ path: [sha, mode] }`. */
const treeOf = (list) => ({
  truncated: false,
  tree: Object.entries(list).map(([path, value]) => {
    const [sha, mode = FILE] = [value].flat();
    return { path, sha, mode, type: 'blob' };
  }),
});
const files = (list) => filesOf(treeOf(list));
const compared = ({ base, reviewed, main, merged }) => mergeOnlyBringsMain({ base: files(base), reviewed: files(reviewed), main: files(main), merged: files(merged) });

test('a tree gives mode and blob of each file, and nothing when GitHub cut it', () => {
  const tree = [{ path: 'a.mjs', mode: FILE, type: 'blob', sha: '1' }, { path: 'dir', mode: '040000', type: 'tree', sha: '2' }];
  assert.deepEqual([...filesOf({ truncated: false, tree })], [['a.mjs', { mode: FILE, sha: '1' }]]);
  assert.equal(filesOf({ truncated: true, tree }), null);
  assert.equal(filesOf({ tree }), null, 'not said to be complete');
  assert.equal(filesOf({}), null);
  assert.equal(filesOf(null), null);
});

// The PR changed tools/a.mjs, main changed ci.yml and removed old.mjs
const before = { 'tools/a.mjs': 'a', 'ci.yml': 'c', 'old.mjs': 'o', 'same.mjs': 's' };
const ours = { ...before, 'tools/a.mjs': 'p' };
const theirs = { 'tools/a.mjs': 'a', 'ci.yml': 'm', 'same.mjs': 's' };
const joined = { 'tools/a.mjs': 'p', 'ci.yml': 'm', 'same.mjs': 's' };
const sides = { base: before, reviewed: ours, main: theirs };

test('a merge that takes main\'s version of every file the PR left alone keeps the reviews', () => {
  assert.deepEqual(compared({ ...sides, merged: joined }), []);
  assert.deepEqual(compared({ ...sides, reviewed: { ...ours, 'new.mjs': 'n' }, merged: { ...joined, 'new.mjs': 'n' } }), [], 'a file the PR added');
});

test('a merge that writes something of its own, or leaves out a change of main, does not', () => {
  const { 'same.mjs': _, ...without } = joined;
  for (const [merged, why] of [
    [{ ...joined, 'ci.yml': 'other' }, 'own text in a file of main'],
    [{ ...joined, 'ci.yml': 'c' }, 'main\'s change dropped'],
    [{ ...joined, 'old.mjs': 'o' }, 'a file main removed is still there'],
    [{ ...joined, 'new.mjs': 'n' }, 'a new file'],
    [{ ...joined, 'tools/a.mjs': 'q' }, 'the PR\'s code changed'],
    [{ ...joined, 'tools/a.mjs': 'a' }, 'the PR\'s change dropped'],
    [{ ...joined, 'same.mjs': 'x' }, 'a file nobody changed'],
    [without, 'a file nobody removed'],
  ]) assert.equal(compared({ ...sides, merged }), null, why);
  assert.equal(mergeOnlyBringsMain({ base: files(before), reviewed: null, main: files(theirs), merged: files(joined) }), null);
});

test('files changed on both sides are left for the check of their text', () => {
  const list = (sha) => ({ 'docs/lessons.md': sha, 'tools/a.mjs': sha });
  assert.deepEqual(compared({ base: list('b'), reviewed: list('p'), main: list('m'), merged: list('j') }), ['docs/lessons.md', 'tools/a.mjs']);
});

test('a file mode that is not the one of the side that decides asks again', () => {
  for (const mode of [SCRIPT, LINK]) {
    assert.equal(compared({ ...sides, merged: { ...joined, 'ci.yml': ['m', mode] } }), null, `main's file as ${mode}`);
    assert.equal(compared({ ...sides, merged: { ...joined, 'tools/a.mjs': ['p', mode] } }), null, `the PR's file as ${mode}`);
    assert.equal(compared({ ...sides, merged: { ...joined, 'same.mjs': ['s', mode] } }), null, `an unchanged file as ${mode}`);
  }
  const both = (base, reviewed, main, merged) => compared({ base: { f: ['b', base] }, reviewed: { f: ['p', reviewed] }, main: { f: ['m', main] }, merged: { f: ['j', merged] } });
  assert.equal(both(FILE, FILE, FILE, SCRIPT), null);
  assert.equal(both(FILE, FILE, FILE, LINK), null);
  assert.equal(both(LINK, LINK, LINK, LINK), null, 'the target of a link is not merged as text');
  assert.deepEqual(both(FILE, SCRIPT, FILE, SCRIPT), ['f'], 'the PR made it executable');
  assert.deepEqual(both(FILE, FILE, SCRIPT, SCRIPT), ['f'], 'main made it executable');
  assert.equal(both(FILE, FILE, SCRIPT, FILE), null, 'main\'s mode dropped');
});

test('a file changed on both sides that is missing in one version asks again', () => {
  const all = { base: { f: 'b' }, reviewed: { f: 'p' }, main: { f: 'm' }, merged: { f: 'j' } };
  assert.deepEqual(compared(all), ['f']);
  for (const version of Object.keys(all)) assert.equal(compared({ ...all, [version]: {} }), null, version);
});

const base = '# Lessons\n\n## Tools\n\n### Old\nText.\n';
const reviewed = `${base}\n### From the PR\nOurs.\n`;
const main = `${base}\n### From main\nTheirs.\n`;

test('two lessons added at the same place and kept both are joined without own words', () => {
  assert.equal(joinedLines({ base, reviewed, main, merged: `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs.\n` }), true);
  assert.equal(joinedLines({ base, reviewed, main: base.replace('Old', 'Older'), merged: reviewed.replace('Old', 'Older') }), true);
});

test('a joined text with a changed, dropped or doubled line is not', () => {
  assert.equal(joinedLines({ base, reviewed, main, merged: `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs, changed.\n` }), false);
  assert.equal(joinedLines({ base, reviewed, main, merged: reviewed }), false);
  assert.equal(joinedLines({ base, reviewed, main, merged: `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs.\nOurs.\n` }), false);
  assert.equal(joinedLines({ base, reviewed, main: base.replace('Text.\n', ''), merged: reviewed }), false, 'main removed a line the merge kept');
  assert.equal(joinedLines({ base, reviewed, main, merged: null }), false);
});

test('changes of both sides are applied like git does, and changes that meet are a conflict', () => {
  const base3 = 'a\nb\nc\nd\ne\nf\ng';
  const ours = 'a\nB\nc\nd\ne\nf\ng';
  const theirs = 'a\nb\nc\nd\ne\nF\ng\nh';
  assert.equal(mergeOf(base3, ours, theirs), 'a\nB\nc\nd\ne\nF\ng\nh');
  assert.equal(mergeOf(base3, ours, ours), ours, 'the same change on both sides');
  assert.equal(mergeOf(base3, ours, 'a\nb\nC\nd\ne\nf\ng'), null, 'next to each other');
  assert.equal(mergeOf(base3, 'a\nX\nY\nZ\ne\nf\ng', 'a\nb\nc\nD\ne\nf\ng'), null, 'inside a larger change of the other side');
});

test('a file both sides changed keeps the reviews when it is git\'s merge or, in Markdown, both sides kept', () => {
  const code = { base: 'a\nb\nc\nd\ne', reviewed: 'a\nB\nc\nd\ne', main: 'a\nb\nc\nd\nE' };
  assert.equal(joinedText({ path: 'ci.yml', ...code, merged: 'a\nB\nc\nd\nE' }), true);
  assert.equal(joinedText({ path: 'ci.yml', ...code, merged: 'a\nB\nc\nd\nE\nrm -rf /' }), false, 'a line of its own');
  assert.equal(joinedText({ path: 'ci.yml', ...code, merged: 'a\nc\nB\nd\nE' }), false, 'lines moved');
  const merged = `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs.\n`;
  assert.equal(joinedText({ path: 'docs/lessons.md', base, reviewed, main, merged }), true);
  assert.equal(joinedText({ path: 'tools/lessons.mjs', base, reviewed, main, merged }), false, 'only Markdown is joined by lines');
  assert.equal(joinedText({ path: 'docs/lessons.md', base, reviewed, main, merged: null }), false);
});

test('equal lines that leave open where a change belongs are no merge without a conflict', () => {
  // The PR removes one of three equal lines, main writes between them
  assert.equal(mergeOf('x\nx\nx', 'x\nx', 'x\nnew\nx\nx'), null);
});

test('one added, dropped, changed or moved line in a file both sides changed asks again', () => {
  const code = { base: 'a\nb\nc\nd\ne', reviewed: 'a\nB\nc\nd\ne', main: 'a\nb\nc\nd\nE' };
  for (const path of ['run.mjs', 'README.md']) {
    assert.equal(joinedText({ path, ...code, merged: 'a\nB\nc\nd\nE' }), true);
    for (const merged of ['a\nB\nc\nnew\nd\nE', 'a\nB\nd\nE', 'a\nB\nC\nd\nE', 'a\nB\nd\nc\nE', 'a\nB\nc\nd\nE\n']) {
      assert.equal(joinedText({ path, ...code, merged }), false, `${path}: ${JSON.stringify(merged)}`);
    }
  }
});

test('Markdown keeps two additions at the same place in either order, each in one piece', () => {
  const text = (...lines) => `# Role\n- old\n${lines.map((l) => `- ${l}\n`).join('')}\n## End\n`;
  const both = { base: text(), reviewed: text('p1', 'p2'), main: text('m1', 'm2') };
  const check = (path, ...lines) => joinedText({ path, ...both, merged: text(...lines) });
  assert.equal(check('a.md', 'p1', 'p2', 'm1', 'm2'), true);
  assert.equal(check('a.md', 'm1', 'm2', 'p1', 'p2'), true);
  for (const lines of [
    ['p1', 'p2', 'm1', 'm2', 'new'], ['p1', 'p2', 'm1'], ['p1', 'p2', 'm1', 'm2', 'm2'],
    ['p2', 'p1', 'm1', 'm2'], ['p1', 'p2', 'm2', 'm1'], ['p1', 'm1', 'm2', 'p2'],
  ]) assert.equal(check('a.md', ...lines), false, lines.join());
  assert.equal(check('a.mjs', 'p1', 'p2', 'm1', 'm2'), false);
  assert.equal(check('a.mdx', 'p1', 'p2', 'm1', 'm2'), false);
});

test('a rule moved from "Never" to "Do" in a role file asks again', () => {
  const role = (doing, never) => ['## Do', ...doing, '## Never', ...never, ''].join('\n');
  const both = { path: 'agents/roles/x.md', base: role(['- test'], ['- push']), reviewed: role(['- test'], ['- push', '- merge']), main: role(['- test'], ['- push', '- skip']) };
  assert.equal(joinedText({ ...both, merged: role(['- test'], ['- push', '- skip', '- merge']) }), true);
  assert.equal(joinedText({ ...both, merged: role(['- test', '- merge'], ['- push', '- skip']) }), false, 'the PR\'s rule');
  assert.equal(joinedText({ ...both, merged: role(['- test', '- push'], ['- skip', '- merge']) }), false, 'an old rule');
});

// Found by the reviewers of #816: a merge of our own accepted these
test('a rule of main under "Never" cannot move to "Do" when the PR swapped the two sections', () => {
  const doing = '## Do\n- run the tests\n- commit often\n';
  const never = '## Never\n- push to main\n- skip a check\n';
  const rule = '- merge without a review\n';
  const role = (...parts) => `# Role\n\n${parts.join('\n')}\n## Result\nA small diff.\n`;
  const both = { path: 'agents/roles/x.md', base: role(doing, never), reviewed: role(never, doing), main: role(doing, never + rule) };
  assert.equal(joinedText({ ...both, merged: role(never + rule, doing) }), true, 'where git puts it');
  assert.equal(joinedText({ ...both, merged: role(never, doing + rule) }), false);
  assert.equal(joinedLines({ ...both, merged: role(never, doing + rule) }), false);
});

test('a conflict in code asks again, also with equal closing lines and another change elsewhere', () => {
  const f = (name, args = '') => `export function ${name}(${args}) {\n  return '${name}';\n}\n\n`;
  const text = (top, middle, end) => `import x from '${top}';\n\n${f('a')}${middle}${f('d')}export const last = ${end};\n`;
  const old = text('x', f('c'), 1);
  const main = text('y', f('fromMain') + f('c'), 1);
  const added = { base: old, reviewed: text('x', f('fromPr') + f('c'), 2), main };
  const changed = { base: old, reviewed: text('x', f('c', 'arg'), 1), main };
  for (const middle of [f('fromMain') + f('fromPr') + f('c'), f('fromPr') + f('fromMain') + f('c')]) {
    assert.equal(joinedText({ path: 'f.mjs', ...added, merged: text('y', middle, 2) }), false, 'a function of both sides at the same place');
    assert.equal(joinedText({ path: 'f.md', ...added, merged: text('y', middle, 2) }), true, 'the same in Markdown');
  }
  assert.equal(joinedText({ path: 'f.mjs', ...changed, merged: text('y', f('fromMain') + f('c', 'arg'), 1) }), false, 'a function before a changed line');
});

test('Markdown asks again when a conflict is not two additions', () => {
  const both = { path: 'a.md', base: '# A\n- old\n- end\n', main: '# A\n- main\n- old\n- end\n' };
  for (const [reviewed, merged] of [
    ['# A\n- new\n- end\n', '# A\n- main\n- new\n- end\n'],
    ['# A\n- end\n', '# A\n- main\n- end\n'],
  ]) assert.equal(joinedText({ ...both, reviewed, merged }), false, 'an addition next to a change or a removal');
  assert.equal(joinedLines({ base, reviewed, main: base.replace('Text.', 'Better text.'), merged: reviewed.replace('Text.', 'Better text.') }), false, 'an addition after a changed line');
  const left = `# A\n${'<'.repeat(40)} ours\n- p\n${'|'.repeat(40)} base\n${'='.repeat(40)}\n- main\n${'>'.repeat(40)} theirs\n- old\n- end\n`;
  assert.equal(joinedText({ ...both, reviewed: '# A\n- p\n- old\n- end\n', merged: left }), false, 'the conflict was committed');
  assert.equal(joinedText({ ...both, base: '', reviewed: 'p', main: 'm', merged: 'p\nm\n' }), false, 'no end of line');
});

test('git that cannot run asks again with a warning', async (t) => {
  const path = process.env.PATH;
  t.after(() => { process.env.PATH = path; });
  const [reviews, lines] = await printed(t, () => {
    process.env.PATH = '';
    return reviewsOf('j', gitHub(story()));
  });
  assert.deepEqual(reviews, {});
  assert.match(lines[0], /^::warning::.*\bj\b.*git/);
});

const blobOf = (content) => {
  const bytes = Buffer.from(content);
  return { encoding: 'base64', size: bytes.length, content: bytes.toString('base64').replace(/(.{60})/g, '$1\n') };
};

test('only a complete text is read', () => {
  assert.equal(textOf(blobOf('Разпис\n'.repeat(30))), 'Разпис\n'.repeat(30));
  assert.equal(textOf(blobOf('')), '');
  assert.equal(textOf({ content: '', encoding: 'none', size: 1352248 }), null, 'the answer for a file above 1 MB');
  assert.equal(textOf({ ...blobOf('half'), size: 8 }), null);
  assert.equal(textOf(blobOf([0x89, 0x50, 0xff])), null, 'not UTF-8');
  assert.equal(textOf(blobOf('a\0b')), null, 'binary');
  assert.equal(textOf(null), null);
});

/**
 * A made-up GitHub. `commits`: sha to `{ parents, verdicts, files, github }`, where a file is its text or
 * `{ mode, blob }`. `answers` replaces the answer of a path; an error in it is thrown. `asked` lists all requests.
 */
function gitHub(commits, { onMain = ['m'], answers = {} } = {}) {
  const asked = [];
  const blobs = new Map();
  const api = async (path) => {
    asked.push(path);
    const key = Object.keys(answers).find((k) => path.includes(k));
    if (key) {
      if (answers[key] instanceof Error) throw answers[key];
      return answers[key];
    }
    const [, kind, rest] = path.match(/^\/\{repo\}\/(commits|compare|git\/trees|git\/blobs)\/(.+)$/);
    if (kind === 'commits') {
      const { parents = ['x'], github } = commits[rest];
      return { parents: parents.map((sha) => ({ sha })), committer: { login: github ? 'web-flow' : 'builder' }, commit: { verification: { verified: Boolean(github) } } };
    }
    if (kind === 'compare') {
      const [from, to] = rest.split('...');
      return from === 'main' ? { ahead_by: onMain.includes(to) ? 0 : 1 } : { merge_base_commit: { sha: 'b' }, files: [] };
    }
    if (kind === 'git/blobs') return blobs.get(rest);
    return treeOf(Object.fromEntries(Object.entries(commits[rest.split('?')[0]].files).map(([name, file]) => {
      const { mode = FILE, blob = blobOf(file) } = typeof file === 'string' ? {} : file;
      const sha = Buffer.from(JSON.stringify(blob)).toString('hex');
      blobs.set(sha, blob);
      return [name, [sha, mode]];
    })));
  };
  const all = async (path) => {
    asked.push(path);
    // GitHub lists the newest status first
    return (commits[path.split('/')[3]].verdicts ?? []).map(([role, state]) => ({ context: `agent-review/${role}`, state }));
  };
  return { api, all, asked };
}

const APPROVED = [['code', 'success'], ['security', 'success']];
const kept = { code: 'success', security: 'success' };
const story = (change = {}) => ({
  b: { files: { 'a.mjs': '1\n2\n3\n4\n5\n', 'c.yml': 'c' } },
  r: { files: { 'a.mjs': 'P\n2\n3\n4\n5\n', 'c.yml': 'c' }, verdicts: APPROVED },
  m: { files: { 'a.mjs': '1\n2\n3\n4\nM\n', 'c.yml': 'main' } },
  j: { files: { 'a.mjs': 'P\n2\n3\n4\nM\n', 'c.yml': 'main' }, parents: ['r', 'm'] },
  ...change,
});
const newCheck = (asked) => asked.filter((p) => /compare|git\//.test(p));

/** Runs `work` and returns its result with the lines it printed. */
async function printed(t, work) {
  const log = t.mock.method(console, 'log', () => {});
  const result = await work();
  return [result, log.mock.calls.map((c) => c.arguments[0])];
}

test('a builder\'s merge of main that adds nothing keeps the verdicts of the reviewed commit', async () => {
  assert.deepEqual(await reviewsOf('j', gitHub(story())), kept);
});

test('a builder\'s merge with a word of its own has only its own verdicts', async () => {
  const { j } = story();
  assert.deepEqual(await reviewsOf('j', gitHub(story({ j: { ...j, files: { ...j.files, 'a.mjs': 'P\n2\nown\n4\nM\n' } } }))), {});
  assert.deepEqual(await reviewsOf('j', gitHub(story({ j: { ...j, files: { ...j.files, 'new.mjs': 'n' } } }))), {});
});

test('a merge whose second parent is not on main, or that has three parents, asks again', async () => {
  assert.deepEqual(await reviewsOf('j', gitHub(story(), { onMain: [] })), {});
  const { j } = story();
  assert.deepEqual(await reviewsOf('j', gitHub(story({ j: { ...j, parents: ['r', 'm', 'm'] } }))), {});
  assert.deepEqual(await reviewsOf('j', gitHub(story({ j: { ...j, parents: ['r'] } }))), {}, 'no merge');
});

test('a rejection is kept like an approval, and a verdict on the merge itself replaces the older one', async () => {
  const { r, j } = story();
  const rejected = { ...r, verdicts: [['code', 'failure'], ['security', 'success']] };
  assert.deepEqual(await reviewsOf('j', gitHub(story({ r: rejected }))), { code: 'failure', security: 'success' });
  assert.deepEqual(await reviewsOf('j', gitHub(story({ r: rejected, j: { ...j, verdicts: [['code', 'success']] } }))), kept);
  assert.deepEqual(await reviewsOf('j', gitHub(story({ j: { ...j, verdicts: [['code', 'failure']] } }))), { code: 'failure', security: 'success' });
});

test('binary and incomplete files that both sides changed ask again', async () => {
  const withFile = (...blobs) => {
    const commits = story();
    ['b', 'r', 'm', 'j'].forEach((sha, i) => { commits[sha].files['x.md'] = { blob: blobs[i] }; });
    return commits;
  };
  // Other blobs in the tree, but the same empty answer for each
  const none = (size) => ({ content: '', encoding: 'none', size });
  assert.deepEqual(await reviewsOf('j', gitHub(withFile(none(1352248), none(1352249), none(1352250), none(1352251)))), {});
  const picture = (byte) => blobOf([0x89, 0x50, byte]);
  assert.deepEqual(await reviewsOf('j', gitHub(withFile(picture(0xf0), picture(0xf1), picture(0xf2), picture(0xf3)))), {});
  assert.deepEqual(await reviewsOf('j', gitHub(withFile(...['a\nb\nc', 'P\nb\nc', 'a\nb\nM', 'P\nb\nM'].map(blobOf)))), kept, 'the same with texts');
});

test('an incomplete list of files asks again', async () => {
  const cut = { ...treeOf({}), truncated: true };
  for (const sha of ['b', 'r', 'm', 'j']) assert.deepEqual(await reviewsOf('j', gitHub(story(), { answers: { [`trees/${sha}?`]: cut } })), {}, sha);
  const compare = (length) => ({ 'compare/r...m': { merge_base_commit: { sha: 'b' }, files: Array(length).fill({}) } });
  assert.deepEqual(await reviewsOf('j', gitHub(story(), { answers: compare(300) })), {});
  assert.deepEqual(await reviewsOf('j', gitHub(story(), { answers: compare(299) })), kept);
});

test('a failed request asks again for this PR with a warning, and the other PRs go on', async (t) => {
  for (const path of ['compare/main...m', 'compare/r...m', 'trees/j', 'blobs/', 'commits/r']) {
    const failing = gitHub(story(), { answers: { [path]: new Error('GET: 502') } });
    const [reviews, lines] = await printed(t, () => Promise.all([reviewsOf('j', failing), reviewsOf('j', gitHub(story()))]));
    assert.deepEqual(reviews, [{}, kept], path);
    assert.equal(lines.length, 1, path);
    assert.match(lines[0], /^::warning::.*\bj\b.*502/);
    t.mock.restoreAll();
  }
});

test('nothing is compared when the commit before the merge has no verdicts, or each role judged the merge itself', async () => {
  const { r, j } = story();
  const none = gitHub(story({ r: { ...r, verdicts: [] } }));
  assert.deepEqual(await reviewsOf('j', none), {});
  assert.deepEqual(newCheck(none.asked), []);
  assert.equal(none.asked.length, 4, 'statuses and commit of both');
  const again = gitHub(story({ j: { ...j, verdicts: APPROVED } }));
  assert.deepEqual(await reviewsOf('j', again), kept);
  assert.deepEqual(newCheck(again.asked), []);
  const needed = gitHub(story());
  await reviewsOf('j', needed);
  assert.equal(newCheck(needed.asked).length, 10, 'two comparisons, four trees and the four texts of a.mjs');
});

test('a merge by GitHub keeps the reviews without a look at the files', async () => {
  const { j } = story();
  const own = { ...j, github: true, files: {} };
  const gh = gitHub(story({ j: own }));
  assert.deepEqual(await reviewsOf('j', gh), kept);
  assert.deepEqual(newCheck(gh.asked), ['/{repo}/compare/main...m']);
  assert.deepEqual(await reviewsOf('j', gitHub(story({ j: own }), { onMain: [] })), {});
});

test('at most 10 merges in a row are followed, by GitHub and by builders', async () => {
  const { r, m } = story();
  for (const github of [true, false]) {
    const commits = { m, c0: { ...r, files: m.files } };
    for (let i = 1; i <= 11; i++) commits[`c${i}`] = { github, parents: [`c${i - 1}`, 'm'], files: m.files };
    const base = { 'compare/c': { merge_base_commit: { sha: 'm' }, files: [] } };
    assert.deepEqual(await reviewsOf('c10', gitHub(commits, { answers: base })), kept);
    assert.deepEqual(await reviewsOf('c11', gitHub(commits, { answers: base })), {});
  }
});

test('the check itself says whether a merge brought only main', async () => {
  const merge = { merge: 'j', reviewed: 'r', main: 'm' };
  assert.equal(await onlyBringsMain(merge, gitHub(story()).api), true);
  await assert.rejects(onlyBringsMain(merge, gitHub(story(), { answers: { 'trees/m': new Error('500') } }).api));
});
