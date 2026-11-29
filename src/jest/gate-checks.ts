import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { applyKnown } from '../compare/apply-known';
import { checkEvolution } from '../compare/check-evolution';
import { compareSnapshots } from '../compare/compare-snapshots';
import { findingKey } from '../compare/finding-key';
import { toVerdict } from '../compare/to-verdict';
import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { FINDING_CODE } from '../constants/finding-code.constant';
import { describeThrown } from '../runtime/describe-thrown';
import { stableJson } from '../shape/stable-json';
import { parseSnapshot } from '../snapshot/parse-snapshot';
import { writeSnapshot } from '../snapshot/write-snapshot';
import { describeSource } from '../sources/describe-source';
import { loadPeerSnapshot } from '../sources/load-peer-snapshot';
import { resolvePeerSource } from '../sources/resolve-peer-source';
import type { ContractsGateOptions } from '../types/contracts-gate-options.type';
import type { Finding } from '../types/finding.type';
import type { GateCheck } from '../types/gate-check.type';
import type { PeerSource } from '../types/peer-source.type';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import type { Verdict } from '../types/verdict.type';

/**
 * The contracts gate checks, without jest: a `describe` title and a list of
 * `{ name, run }`, where `run` throws an error with the reason. `contractsGate`
 * only registers them as `it`; the logic is tested in the spec process, not
 * through the built package.
 *
 * - the snapshot built from the code matches the committed one by CONTENT, not
 *   by text; `CONTRACTS_UPDATE=1` rewrites the file through the formatter;
 * - the sample did not degenerate (`minContracts`);
 * - the change against the previous snapshot of our side (`previous`);
 * - for every other side: the snapshot is obtained (not obtained is RED, not a skip),
 *   there are no violations, no "not proven", the known divergences have a reason and
 *   still exist; writer examples are parsed by the real schema (`runtime`).
 */
export function gateChecks(options: ContractsGateOptions): {
  readonly title: string;
  readonly checks: readonly GateCheck[];
} {
  if (!(options.minContracts >= 1)) {
    throw new Error(
      'contractsGate: minContracts must be at least 1, otherwise "matched" on an empty snapshot',
    );
  }
  const minReason = options.minReasonLength ?? 30;
  const checks: GateCheck[] = [];
  const check = (name: string, run: () => void): void => {
    checks.push({ name, run });
  };
  let own: SnapshotDocument | undefined;
  const mine = (): SnapshotDocument => {
    own ??= options.snapshot();
    return own;
  };
  const listed = (findings: readonly Finding[]): string =>
    findings.map((finding) => `  ${findingKey(finding)} — ${finding.message}`).join('\n');
  const load = (source: PeerSource): (() => SnapshotDocument) => {
    let outcome: { readonly document?: SnapshotDocument; readonly error?: Error } | undefined;
    return () => {
      if (outcome === undefined) {
        try {
          // Relative paths are from the gate root, not from the directory jest was started from.
          outcome = { document: loadPeerSnapshot(resolvePeerSource(source, options.root)) };
        } catch (error) {
          outcome = { error: error instanceof Error ? error : new Error(describeThrown(error)) };
        }
      }
      if (outcome.error !== undefined) {
        throw outcome.error;
      }
      return outcome.document as SnapshotDocument;
    };
  };
  const knownChecks = (
    label: string,
    verdict: () => Verdict,
    known: Readonly<Record<string, string>> | undefined,
  ): void => {
    check(`${label}: no violations outside the known divergences`, () => {
      const open = applyKnown(verdict(), known ?? {}, minReason).verdict.violations;
      if (open.length > 0) {
        throw new Error(`${label}: ${open.length} violation(s):\n${listed(open)}`);
      }
    });
    check(`${label}: no "not proven" outside the known divergences`, () => {
      const open = applyKnown(verdict(), known ?? {}, minReason).verdict.unproven;
      if (open.length > 0) {
        throw new Error(`${label}: ${open.length} not proven:\n${listed(open)}`);
      }
    });
    if (known !== undefined && Object.keys(known).length > 0) {
      check(`${label}: known divergences have a reason and still exist`, () => {
        const outcome = applyKnown(verdict(), known, minReason);
        if (outcome.stale.length > 0 || outcome.unexplained.length > 0) {
          throw new Error(
            `${label}: stale: ${outcome.stale.join(', ') || 'none'}; without a reason: ${outcome.unexplained.join(', ') || 'none'}`,
          );
        }
      });
    }
  };

  check(`the snapshot matches the committed one (${options.committed})`, () => {
    const path = join(options.root, options.committed);
    if (process.env[CONTRACT_FORMAT.UPDATE_ENV] === '1') {
      // In CI a rewritten snapshot would be compared with itself: the check would always be green.
      const ci = process.env.CI;
      if (ci !== undefined && ci !== '' && ci !== '0' && ci.toLowerCase() !== 'false') {
        throw new Error(
          `${CONTRACT_FORMAT.UPDATE_ENV}=1 in CI (CI=${ci}): the snapshot would be rewritten and match itself, so the check would always be green. Rebuild the snapshot locally and commit it`,
        );
      }
      writeSnapshot(path, mine(), {
        cwd: options.root,
        ...(options.formatter === undefined ? {} : { formatter: options.formatter }),
      });
    }
    if (!existsSync(path)) {
      throw new Error(
        `no committed snapshot ${options.committed}: build it with ${CONTRACT_FORMAT.UPDATE_ENV}=1`,
      );
    }
    const committed = parseSnapshot(readFileSync(path, 'utf8'), options.committed);
    const generated = mine();
    const names = [
      ...new Set([...Object.keys(committed.contracts), ...Object.keys(generated.contracts)]),
    ].sort();
    const stale = names.filter(
      (name) =>
        stableJson(Object.hasOwn(committed.contracts, name) ? committed.contracts[name] : null) !==
        stableJson(Object.hasOwn(generated.contracts, name) ? generated.contracts[name] : null),
    );
    if (stale.length > 0) {
      // They differ: rebuild with CONTRACTS_UPDATE=1 and commit together with the code change.
      throw new Error(
        `snapshot ${options.committed} is stale: ${stale.join(', ')}; rebuild it (${CONTRACT_FORMAT.UPDATE_ENV}=1)`,
      );
    }
  });

  check(`the sample did not degenerate: at least ${options.minContracts} contract(s)`, () => {
    const count = Object.keys(mine().contracts).length;
    if (count < options.minContracts) {
      throw new Error(`the snapshot has ${count} contract(s), expected at least ${options.minContracts}`);
    }
  });

  if (options.previous !== undefined) {
    const previous = load(options.previous.source);
    const label = `change against ${describeSource(options.previous.source)}`;
    check(`${label}: the previous snapshot is obtained`, () => {
      previous();
    });
    knownChecks(label, () => checkEvolution(previous(), mine()), options.previous.known);
  }

  for (const peer of options.peers ?? []) {
    const theirs = load(peer.source);
    const mode = peer.mode ?? 'compatible';
    check(`${peer.name}: the other side's snapshot is obtained (${describeSource(peer.source)})`, () => {
      theirs();
    });
    const verdict = (): Verdict => {
      const base = compareSnapshots(mine(), theirs(), {
        mode,
        labels: ['here', peer.name],
        ...(peer.only === undefined ? {} : { only: peer.only }),
      });
      const rejected: Finding[] = [];
      // The only selection also limits example parsing: outside the selection the side did not ask for a comparison.
      const selected = peer.only?.map((name) => name.trim());
      for (const contract of options.runtime ?? []) {
        if (selected !== undefined && !selected.includes(contract.name)) {
          continue;
        }
        const peerContracts = theirs().contracts;
        const entry = Object.hasOwn(peerContracts, contract.name) ? peerContracts[contract.name] : undefined;
        const ownContracts = mine().contracts;
        const local = Object.hasOwn(ownContracts, contract.name) ? ownContracts[contract.name] : undefined;
        if (
          entry === undefined ||
          local === undefined ||
          entry.role === 'reader' ||
          local.role === 'writer'
        ) {
          continue;
        }
        entry.examples.forEach((example, index) => {
          // The version field is put by the WRITER, its own one (from its snapshot), not the one the reader looks for.
          const payload =
            entry.versionField === null ||
            typeof example !== 'object' ||
            example === null ||
            Array.isArray(example)
              ? example
              : { ...(example as Record<string, unknown>), [entry.versionField]: entry.version };
          const reject = (reason: string): void => {
            rejected.push({
              contract: contract.name,
              code: FINDING_CODE.exampleRejected,
              path: `examples[${index}]`,
              message: `writer ${peer.name} → reader here: the reader schema rejected example #${index + 1}: ${reason}`,
            });
          };
          try {
            const outcome = contract.read(payload) as { then?: unknown } | null;
            if (
              (typeof outcome === 'object' || typeof outcome === 'function') &&
              outcome !== null &&
              typeof outcome.then === 'function'
            ) {
              // The gate will not wait for an asynchronous read: the rejection must not stay unhandled.
              (outcome as PromiseLike<unknown>).then(
                () => undefined,
                () => undefined,
              );
              reject('read returned a Promise: the gate checks only a synchronous read');
            }
          } catch (error) {
            reject(describeThrown(error, 'message'));
          }
        });
      }
      return toVerdict([...base.violations, ...rejected], base.unproven, base.notes);
    };
    knownChecks(`${peer.name}: compatibility (${mode})`, verdict, peer.known);
  }

  return { title: options.title ?? 'contracts', checks };
}
