import { ContractDefinitionError } from '../errors/contract-definition.error';

/**
 * An argument for the `cmd.exe /d /s /c "…"` line that launches the wrapper
 * `node_modules/.bin/<name>.cmd`. Quotes by themselves do not protect against cmd.exe:
 * `%VAR%` expands inside them too, `&`/`|` after a pair of quotes cut the command.
 * So: first the argv parsing rules of a program (backslashes before
 * a quote are doubled, a quote becomes `\"`, trailing backslashes are doubled),
 * then quotes around, then `^` before EVERY metacharacter, including the
 * quotes themselves: cmd.exe never enters quote mode and strips every `^`.
 * The `.cmd` wrapper passes the arguments on through `%*`, and cmd.exe parses
 * the line a second time, so the escaping is double. `%` after `^` does not form a variable
 * name without `^`, and an undefined variable in the command line stays
 * as is: `%PATH%` reaches the program literally.
 *
 * A line break cannot be expressed in a cmd.exe command line: a snapshot rejection.
 */
export function quoteCmdArgument(argument: string): string {
  if (/[\r\n\0]/.test(argument)) {
    throw new ContractDefinitionError(
      'snapshot',
      argument,
      'a path with a line break cannot be passed to cmd.exe; rename it',
    );
  }
  // cmd.exe metacharacters: each is escaped with `^`, otherwise cmd parses it itself.
  const CMD_META = /([()\][%!^"`<>&|;, *?])/g;
  const msvcrt = argument.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  return `"${msvcrt}"`.replace(CMD_META, '^$1').replace(CMD_META, '^$1');
}
