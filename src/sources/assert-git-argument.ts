import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';

/**
 * A revision, a URL and a path that go to git do not start with `-`: otherwise git
 * would take them for an option (`--output=<file>` of `show`/`archive`, `--upload-pack=<command>`
 * of `fetch`). The value comes from the CI configuration, that is, from someone who may
 * change the configuration but not run commands on the runner. The rejection comes before calling
 * git; besides, the calls separate options and positional arguments
 * `--end-of-options`.
 */
export function assertGitArgument(value: string, what: string, source: string): void {
  if (value === '') {
    throw new PeerSnapshotUnavailableError(source, `${what}: empty value`);
  }
  if (value.startsWith('-')) {
    throw new PeerSnapshotUnavailableError(
      source,
      `${what} ${JSON.stringify(value)} starts with "-": git would take it for an option`,
    );
  }
}
