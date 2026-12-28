// @vitest-environment node
// The linter of the client (#331) finds the faults it is there for: planted code with a wrong hook
// dependency and a button without a name each gives a finding, and the same code repaired gives none.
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

describe('the linter of the client', () => {
  it('finds a hook that misses a dependency', async () => {
    expect(await rulesFor(WRONG_DEPENDENCY)).toContain('react-hooks/exhaustive-deps');
  }, 60_000);

  it('finds a button and a Material UI icon button without a name', async () => {
    const rules = await rulesFor(NAMELESS_BUTTON);
    expect(rules.filter((r) => r === 'jsx-a11y/control-has-associated-label')).toHaveLength(2);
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
