import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');

/** README ```ts blocks: the first line is `// examples/<file>.ts`, the rest is a verbatim piece of that file. */
const blocks = (readme: string): Array<{ readonly label: string; readonly body: string }> =>
  [...readFileSync(join(ROOT, readme), 'utf8').matchAll(/```ts\n([\s\S]*?)```/g)].map((match) => {
    const [label = '', ...rest] = (match[1] ?? '').split('\n');
    return { label, body: rest.join('\n').trim() };
  });

/**
 * TypeScript code in the README is only files from examples/: typecheck checks them
 * against the real API and the consumer matrix against the built package.
 * A block that is not in the examples could drift from the API unnoticed.
 */
describe.each(['README.md', 'README.ru.md'])('%s quotes examples/', (readme) => {
  const found = blocks(readme);

  it('there are no fewer blocks than example files (the sample did not degenerate)', () => {
    const files = readdirSync(join(ROOT, 'examples')).filter((file) => file.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(found.length).toBeGreaterThanOrEqual(files.length);
  });

  it('every block is named by an example file and is present in it verbatim', () => {
    const problems = found.flatMap(({ label, body }) => {
      const file = /^\/\/ (examples\/[a-z.-]+\.ts)$/.exec(label)?.[1];
      if (file === undefined || !existsSync(join(ROOT, file))) {
        return [`a block without an example file: ${label}`];
      }
      return body !== '' && readFileSync(join(ROOT, file), 'utf8').includes(body)
        ? []
        : [`${file}: the block text diverges from the file`];
    });
    expect(problems).toEqual([]);
  });
});
