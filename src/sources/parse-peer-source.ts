import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';
import type { PeerSource } from '../types/peer-source.type';

/**
 * A snapshot source from a CLI string:
 * `file:<path>` (or just a path), `git:<repository>#<ref>:<path>`,
 * `clone:<url>#<ref>:<path>`, `deployed:<record>@<repository or url>`.
 * The revision is separated by the LAST `#`, the path by the first `:` after it (git does not allow colons
 * in a ref name), so `C:\…` and `https://…` parse.
 */
export function parsePeerSource(text: string): PeerSource {
  const fail = (detail: string): never => {
    throw new PeerSnapshotUnavailableError(text, detail);
  };
  const located = (rest: string): { readonly where: string; readonly ref: string; readonly path: string } => {
    const hash = rest.lastIndexOf('#');
    if (hash <= 0) {
      return fail('expected <where>#<ref>:<path>');
    }
    const tail = rest.slice(hash + 1);
    const colon = tail.indexOf(':');
    if (colon <= 0 || colon === tail.length - 1) {
      return fail('expected <where>#<ref>:<path>');
    }
    return { where: rest.slice(0, hash), ref: tail.slice(0, colon), path: tail.slice(colon + 1) };
  };
  if (text.startsWith('git:')) {
    const { where, ref, path } = located(text.slice(4));
    return { kind: 'git', repo: where, ref, path };
  }
  if (text.startsWith('clone:')) {
    const { where, ref, path } = located(text.slice(6));
    return { kind: 'clone', url: where, ref, path };
  }
  if (text.startsWith('deployed:')) {
    const rest = text.slice(9);
    const at = rest.indexOf('@');
    if (at <= 0 || at === rest.length - 1) {
      return fail('expected deployed:<record>@<repository>');
    }
    return { kind: 'deployed', record: rest.slice(0, at), repo: rest.slice(at + 1) };
  }
  const path = text.startsWith('file:') ? text.slice(5) : text;
  return path === '' ? fail('empty path') : { kind: 'file', path };
}
