import { ContractDefinitionError } from '../errors/contract-definition.error';
import { quoteCmdArgument } from './quote-cmd-argument';

/**
 * Launching the `node_modules/.bin/<name>.cmd` wrapper on Windows. Node does not run `.cmd` without
 * a shell (EINVAL, CVE-2024-27980), and `shell: true` with an argument array
 * gives DeprecationWarning DEP0190 since Node 24 (a rejection in the future) and
 * glues the arguments without escaping. So the line for cmd.exe is assembled by
 * the library: `cmd.exe /d /s /c "<program> <arguments>"` with
 * `windowsVerbatimArguments`: Node passes it as is. The program goes without
 * quotes, with `^` before metacharacters; the arguments through `quoteCmdArgument`.
 */
export function buildCmdInvocation(
  wrapper: string,
  args: readonly string[],
  comspec: string = process.env.comspec ?? 'cmd.exe',
): { readonly command: string; readonly args: readonly string[] } {
  if (/[\r\n\0"]/.test(wrapper)) {
    throw new ContractDefinitionError(
      'snapshot',
      wrapper,
      'a formatter path with " or a line break cannot be expressed in a cmd.exe command line',
    );
  }
  const program = wrapper.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1');
  const line = [program, ...args.map(quoteCmdArgument)].join(' ');
  return { command: comspec, args: ['/d', '/s', '/c', `"${line}"`] };
}
