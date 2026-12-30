// @vitest-environment node
// The linter of the client (#331) finds the faults it is there for: planted code with a wrong hook
// dependency, a button without a name and an effect that begins with a reset each gives a finding, and the same
// code repaired gives none.
import { ESLint } from 'eslint';

const PLANTED = 'src/components/Planted.tsx';
// The configuration of `npm run lint`; only the planted file, which exists nowhere on disk, gets a project of its own.
const linter = new ESLint({
  cwd: process.cwd(),
  overrideConfig: {
    files: [PLANTED],
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: [PLANTED], defaultProject: 'tsconfig.json' } } },
  },
});

/** The rules that report `code` as if it were a file of the client. */
async function rulesFor(code: string): Promise<string[]> {
  const [result] = await linter.lintText(code, { filePath: PLANTED });
  return result.messages.map((m) => m.ruleId ?? m.message);
}

const WRONG_DEPENDENCY = `import { useEffect, useState } from 'react';
export function Planted({ id }: { id: string }) {
  const [name, setName] = useState('');
  useEffect(() => {
    document.title = id + name;
  }, [name]);
  return <p onClick={() => setName('x')}>{name}</p>;
}
`;

const NAMELESS_BUTTON = `import IconButton from '@mui/material/IconButton';
export function Planted({ onDelete }: { onDelete: () => void }) {
  return <button type="button" onClick={onDelete}></button>;
}
export function PlantedIcon({ onDelete }: { onDelete: () => void }) {
  return <IconButton onClick={onDelete} />;
}
`;

const RESET_IN_EFFECT = `import { useEffect, useState } from 'react';
export function Planted({ id, load }: { id: string; load: (id: string) => Promise<string> }) {
  const [name, setName] = useState<string>();
  useEffect(() => {
    setName(undefined);
    load(id).then(setName, () => undefined);
  }, [id, load]);
  return <p>{name ?? '…'}</p>;
}
`;

/** The same component, with the answer kept together with its key. */
const ANSWER_WITH_KEY = `import { useEffect, useState } from 'react';
export function Planted({ id, load }: { id: string; load: (id: string) => Promise<string> }) {
  const [answer, setAnswer] = useState<{ id: string; name: string }>();
  useEffect(() => {
    load(id).then((name) => setAnswer({ id, name }), () => undefined);
  }, [id, load]);
  return <p>{answer?.id === id ? answer.name : '…'}</p>;
}
`;

describe('the linter of the client', () => {
  it('finds a hook that misses a dependency', async () => {
    expect(await rulesFor(WRONG_DEPENDENCY)).toContain('react-hooks/exhaustive-deps');
  }, 60_000);

  it('finds a button and a Material UI icon button without a name', async () => {
    const rules = await rulesFor(NAMELESS_BUTTON);
    expect(rules.filter((r) => r === 'jsx-a11y/control-has-associated-label')).toHaveLength(2);
  }, 60_000);

  it('finds an effect that begins with a reset, and nothing once the answer is kept with its key', async () => {
    expect(await rulesFor(RESET_IN_EFFECT)).toEqual(['react-hooks/set-state-in-effect']);
    expect(await rulesFor(ANSWER_WITH_KEY)).toEqual([]);
  }, 60_000);

  it('says nothing about the same code once it is repaired', async () => {
    const repaired = NAMELESS_BUTTON.replace('></button>', ' aria-label="Изтрий"></button>').replace(
      '<IconButton onClick',
      '<IconButton aria-label="Изтрий" onClick',
    );
    expect(await rulesFor(repaired)).toEqual([]);
    const hook = WRONG_DEPENDENCY.replace('}, [name]);', '}, [id, name]);').replace(
      '<p onClick={() => setName(\'x\')}>',
      '<button type="button" onClick={() => setName(\'x\')}>',
    ).replace('{name}</p>', '{name}</button>');
    expect(await rulesFor(hook)).toEqual([]);
  }, 60_000);
});
