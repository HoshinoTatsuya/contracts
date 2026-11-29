import { FINDING_CODE } from '../constants/finding-code.constant';
import type { Finding } from '../types/finding.type';
import type { Shape } from '../types/shape.type';
import { validateAgainstShape } from './validate-against-shape';

/** Writer examples that the reader will not accept: one violation per issue. */
export function checkExamples(
  examples: readonly unknown[],
  reader: Shape,
  options: { readonly contract: string; readonly direction: string },
): Finding[] {
  return examples.flatMap((example, index) =>
    validateAgainstShape(example, reader).map((issue) => ({
      contract: options.contract,
      code: FINDING_CODE.exampleRejected,
      path: issue.path,
      message: `${options.direction}: the reader will not accept writer example #${index + 1}: ${issue.path === '' ? 'root' : `"${issue.path}"`}: ${issue.message}`,
    })),
  );
}
