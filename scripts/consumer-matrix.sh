#!/usr/bin/env bash
# Consumer matrix: the built package (npm pack) is installed into throwaway
# projects with different module settings (CJS, node16, nodenext, ESM with
# nodenext and bundler) and different typescript versions (5.9, 6.0, 7.0 and 7.1 beta),
# everywhere strict + exactOptionalPropertyTypes + skipLibCheck: false (the package
# declarations are checked by the consumer's own tsc). In each: tsc over code
# that uses the root, `./jest` and `./typescript` as written in the
# README (including the gate's `runtime: [contract]`); loading the entries at runtime
# with the condition the project chooses (require or import); a snapshot from
# TypeScript sources by the installed compiler (the engine follows its API) against
# the reference; the jest gate with real jest (for CJS on 5.9: ts-jest does not work with
# TS 6+); the built `contracts` CLI with a `.cjs` and a `.mjs` snapshot module.
#
# Run: scripts/consumer-matrix.sh (pnpm run test:consumers), only under
# the shared run lock. Directories come from mkdtemp and are removed at the end.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/contracts-consumers-XXXXXX")"
cleanup() {
  case "${WORK}" in
    "${TMPDIR:-/tmp}"/contracts-consumers-*) rm -rf "${WORK}" ;;
  esac
}
trap cleanup EXIT

(cd "${ROOT}" && pnpm run build >/dev/null && npm pack --silent --pack-destination "${WORK}" >/dev/null)
TARBALL="$(ls "${WORK}"/hoshinotatsuya-contracts-*.tgz)"

CONSUMER_TS="import {
  compareSnapshots,
  createSnapshot,
  defineContract,
  FINDING_CODE,
  gateChecks,
  type ExtraFieldsPolicy,
  type RuntimeReader,
  type Shape,
  type Verdict,
} from '@hoshinotatsuya/contracts';
import type { ContractsGateOptions } from '@hoshinotatsuya/contracts/jest';
import type { typeScriptContract } from '@hoshinotatsuya/contracts/typescript';
import { z } from 'zod';

// skipLibCheck hides errors in the package declarations, and an unresolvable import in them
// silently becomes any. The assertion below does not compile if an export became any.
type IsAny<T> = 0 extends 1 & T ? true : false;
type NotAny<T> = IsAny<T> extends true ? never : true;
export const typed: [
  NotAny<typeof defineContract>, NotAny<typeof gateChecks>, NotAny<typeof typeScriptContract>,
  NotAny<Verdict>, NotAny<Shape>, NotAny<ContractsGateOptions>, NotAny<RuntimeReader>,
] = [true, true, true, true, true, true, true];

export const ScanTask = defineContract({
  name: 'scan-task',
  version: '1.3.0',
  schema: z.object({ taskId: z.string(), hosts: z.array(z.string()), trace: z.string().optional() }),
  wire: { queue: 'scan-tasks', lockKey: (taskId: string) => \`scan:lock:\${taskId}\` },
  examples: [{ taskId: 't-1', hosts: ['a.example'] }],
});
export const payload = ScanTask.write({ taskId: 't', hosts: [] });
export const queue: string = ScanTask.wire.queue;
export const policy: ExtraFieldsPolicy = 'refused';
export const snapshot = () => createSnapshot({ writes: [ScanTask] });
export const verdict: Verdict = compareSnapshots(snapshot(), snapshot(), { mode: 'mirror' });
export const code: string = FINDING_CODE.notProven;
// As in the README: our own contract with a concrete schema goes into the gate's runtime.
export const gate: ContractsGateOptions = {
  root: '.',
  snapshot,
  committed: 'contracts.snapshot.json',
  minContracts: 1,
  runtime: [ScanTask],
};
export const checks: number = gateChecks(gate).checks.length;
"

SPEC_TS="import { contractsGate } from '@hoshinotatsuya/contracts/jest';
import { checks, payload, verdict } from './consumer';

it('the package root works in the consumer', () => {
  expect([checks, payload.contractVersion, verdict.ok]).toEqual([2, '1.3.0', true]);
});

// The gate from the package registers its own it in the consumer's spec.
contractsGate({
  root: __dirname,
  snapshot: () => ({ format: 'contracts-snapshot/2', contracts: {} }),
  committed: 'absent.json',
  minContracts: 1,
  title: 'gate in the consumer',
});
"

DTO_TS="import type { Proto } from './proto.js';
export enum Kind { Scan = 'scan', Probe = 'probe' }
export interface Dto { proto: Proto; port?: number; kind: Kind; pair: [string, number?]; key: \`lock:\${string}\` }
export const QUEUES = { scan: 'scan-tasks', lock: (id: string) => \`lock:\${id}\` } as const;
"
PROTO_TS="export type Proto = 'http' | 'https';
"
# The snapshot from sources and the engine kind are the same for all typescript versions, except the engine kind.
TS_SNAPSHOT='{"role":"writer","version":"1.0.0","versionField":null,"legacyVersion":null,"extraFields":"unchecked","shape":{"kind":"object","fields":{"key":{"optional":false,"shape":{"kind":"template","pattern":"^lock:[\\s\\S]{0,}$"}},"kind":{"optional":false,"shape":{"kind":"enum","values":["probe","scan"]}},"pair":{"optional":false,"shape":{"kind":"tuple","items":[{"kind":"string"},{"kind":"union","options":[{"kind":"number"},{"kind":"undefined"}]}]}},"port":{"optional":true,"shape":{"kind":"number"}},"proto":{"optional":false,"shape":{"kind":"enum","values":["http","https"]}}},"unknownKeys":"strip"},"wire":{"QUEUES.scan":{"type":"string","value":"scan-tasks"},"QUEUES.lock":{"type":"template","arity":1,"value":"lock:${0}"}},"examples":[]}'
TS_RUN="const source = t.typeScriptContract({ name: 'dto', version: '1.0.0', file: 'src/dto.ts', type: 'Dto', wire: { file: 'src/dto.ts', names: ['QUEUES'] } });
const program = t.createProgram(['src/dto.ts']);
program.dispose();
process.stdout.write(program.compiler.api + ' ' + JSON.stringify(source.snapshot('writer')));"

SNAP_CJS="const { createSnapshot, defineContract } = require('@hoshinotatsuya/contracts');
const { z } = require('zod');
exports.snapshot = () =>
  createSnapshot({ writes: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: z.string() }) })] });
"
SNAP_MJS="import { createSnapshot, defineContract } from '@hoshinotatsuya/contracts';
import { z } from 'zod';
export const snapshot = () =>
  createSnapshot({ writes: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: z.string() }) })] });
"

failures=0
fail() {
  echo "$1"
  failures=$((failures + 1))
}
run_case() {
  local label="$1" module="$2" resolution="$3" type="$4" jest="$5" typescript="$6"
  local dir="${WORK}/${label}"
  mkdir -p "${dir}/src"
  # ts-jest (and jest for .ts with it) only where it works: typescript 5.9.
  local jest_deps=""
  if [[ "${jest}" == "jest" ]]; then
    jest_deps='"jest": "30.5.2", "ts-jest": "29.4.5",'
  fi
  cat >"${dir}/package.json" <<JSON
{
  "name": "consumer-${label}",
  "private": true,
  "type": "${type}",
  "dependencies": {
    "@hoshinotatsuya/contracts": "file:${TARBALL}",
    "zod": "4.6.5"
  },
  "devDependencies": {
    "@jest/globals": "30.5.2",
    "@types/jest": "30.0.0",
    "@types/node": "24.0.15",
    ${jest_deps}
    "typescript": "${typescript}"
  }
}
JSON
  local resolution_line=""
  if [[ -n "${resolution}" ]]; then
    resolution_line="\"moduleResolution\": \"${resolution}\","
  fi
  cat >"${dir}/tsconfig.json" <<JSON
{
  "compilerOptions": {
    "module": "${module}",
    ${resolution_line}
    "target": "ES2024",
    "strict": true,
    "exactOptionalPropertyTypes": true,
    "esModuleInterop": true,
    "skipLibCheck": false,
    "types": ["jest", "node"],
    "noEmit": true
  },
  "include": ["src"]
}
JSON
  printf '%s' "${CONSUMER_TS}" >"${dir}/src/consumer.ts"
  printf '%s' "${DTO_TS}" >"${dir}/src/dto.ts"
  printf '%s' "${PROTO_TS}" >"${dir}/src/proto.ts"
  # ESM with nodenext requires an extension in a relative import.
  if [[ "${type}" == "module" && "${resolution}" == "nodenext" ]]; then
    printf '%s' "${SPEC_TS}" | sed "s#'./consumer'#'./consumer.js'#" >"${dir}/src/consumer.spec.ts"
  else
    printf '%s' "${SPEC_TS}" >"${dir}/src/consumer.spec.ts"
  fi
  cat >"${dir}/jest.config.js" <<'JS'
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  maxWorkers: 2,
};
JS
  if [[ "${type}" == "module" ]]; then
    mv "${dir}/jest.config.js" "${dir}/jest.config.cjs"
  fi
  # jest 30.5+ pulls @parcel/watcher with an install script; pnpm 11+ refuses the install without a decision.
  cat >"${dir}/pnpm-workspace.yaml" <<'YAML'
packages:
  - '.'
allowBuilds:
  '@parcel/watcher': false
YAML
  (cd "${dir}" && pnpm install --prefer-offline --silent >"${dir}/install.log" 2>&1) || {
    fail "${label}: install failed"; tail -5 "${dir}/install.log"; return
  }
  # skipLibCheck: false: the package declarations are checked by the consumer's tsc. Errors in FOREIGN declarations (@types/node 24.0
  # under TS 6+, zod under 7.1 beta) are not about the package: red means only errors in the package declarations and in the consumer code.
  local status=0
  (cd "${dir}" && node_modules/.bin/tsc -p tsconfig.json >"${dir}/tsc.log" 2>&1) || status=$?
  local ours foreign
  ours="$(grep -E 'error TS[0-9]+' "${dir}/tsc.log" | grep -E '(@hoshinotatsuya/contracts/|(^|/)src/[a-z.-]+\.ts\()' || true)"
  foreign="$(grep -cE 'error TS[0-9]+' "${dir}/tsc.log" || true)"
  if [[ "${status}" -ne 0 && "${status}" -ne 1 && "${status}" -ne 2 ]]; then
    fail "${label}: tsc did not run (code ${status})"; head -8 "${dir}/tsc.log"
  elif [[ -n "${ours}" ]]; then
    fail "${label}: tsc is RED in the package declarations or the consumer code"; printf '%s\n' "${ours}" | head -8
  elif [[ "${status}" -ne 0 && "${foreign}" -eq 0 ]]; then
    fail "${label}: tsc exited with code ${status} without parsed errors"; head -8 "${dir}/tsc.log"
  else
    echo "${label}: tsc (skipLibCheck: false): the package and the code are green; errors in foreign declarations: ${foreign}"
  fi
  # README examples (examples/*.ts) against the built package: in CJS projects tsc with output, then
  # the quick start is executed (snapshot, write → read). ESM with nodenext requires extensions in imports, so they are not run there.
  if [[ "${type}" == "commonjs" ]]; then
    mkdir -p "${dir}/examples"
    cp "${ROOT}"/examples/*.ts "${dir}/examples/"
    cat >"${dir}/tsconfig.examples.json" <<'JSON'
{ "extends": "./tsconfig.json", "compilerOptions": { "noEmit": false, "outDir": "out-examples", "rootDir": "examples" }, "include": ["examples"] }
JSON
    local examples_status=0 examples_ours
    (cd "${dir}" && node_modules/.bin/tsc -p tsconfig.examples.json >"${dir}/tsc-examples.log" 2>&1) || examples_status=$?
    examples_ours="$(grep -E 'error TS[0-9]+' "${dir}/tsc-examples.log" | grep -E '(@hoshinotatsuya/contracts/|(^|/)examples/[a-z.-]+\.ts\()' || true)"
    if [[ -n "${examples_ours}" || ! -f "${dir}/out-examples/contracts.js" ]]; then
      fail "${label}: README examples: tsc is RED (code ${examples_status})"; printf '%s\n' "${examples_ours}" | head -8
    elif (cd "${dir}" && node -e "
      const assert = require('node:assert/strict');
      const ex = require('./out-examples/contracts.js');
      const doc = ex.snapshot();
      assert.deepEqual(Object.keys(doc.contracts).sort(), ['email-sent', 'send-email']);
      assert.equal(doc.contracts['send-email'].role, 'writer');
      assert.equal(doc.contracts['email-sent'].role, 'reader');
      assert.deepEqual(doc.contracts['send-email'].wire.lockKey, { type: 'template', arity: 1, value: 'email:lock:\${0}' });
      const payload = ex.SendEmail.write({ jobId: 'j-2', to: ['b@example.com'], priority: 'high' });
      assert.equal(payload.contractVersion, '1.3.0');
      const read = ex.SendEmail.read({ ...payload, extra: 1 });
      assert.deepEqual([read.data.jobId, read.version, read.unknownFields], ['j-2', '1.3.0', ['extra']]);
    " >"${dir}/examples.log" 2>&1); then
      echo "${label}: README examples compile and run"
    else
      fail "${label}: README examples: execution is RED"; tail -8 "${dir}/examples.log"
    fi
  fi
  # Runtime with the same condition the declarations choose: import for an ESM project, require for CJS.
  local check='typeof c.defineContract === "function" && typeof c.gateChecks === "function" && Object.isFrozen(c.FINDING_CODE) && typeof t.typeScriptContract === "function"'
  local runtime="const c = require('@hoshinotatsuya/contracts'); const t = require('@hoshinotatsuya/contracts/typescript'); if (!(${check})) process.exit(1);"
  local input=commonjs
  if [[ "${type}" == "module" ]]; then
    runtime="const c = await import('@hoshinotatsuya/contracts'); const t = await import('@hoshinotatsuya/contracts/typescript'); if (!(${check})) process.exit(1);"
    input=module
  fi
  if (cd "${dir}" && node --input-type="${input}" -e "${runtime}" >"${dir}/runtime.log" 2>&1); then
    echo "${label}: entry runtime is green"
  else
    fail "${label}: entry runtime is RED"; head -5 "${dir}/runtime.log"
  fi
  # A snapshot from sources by the installed typescript: the engine follows the package API (7.x is native), the snapshot is as in the reference.
  local api=classic
  if [[ "${typescript}" == 7.* ]]; then
    api=native
  fi
  local ts_load="const t = require('@hoshinotatsuya/contracts/typescript');"
  if [[ "${type}" == "module" ]]; then
    ts_load="const t = await import('@hoshinotatsuya/contracts/typescript');"
  fi
  (cd "${dir}" && node --input-type="${input}" -e "${ts_load} ${TS_RUN}" >"${dir}/typescript.out" 2>"${dir}/typescript.log") || true
  # Comparing parsed JSON, not the string: the snapshot key order is not part of the contract.
  if node -e "
    const [api, ...rest] = require('node:fs').readFileSync(process.argv[1], 'utf8').split(' ');
    const same = api === process.argv[2] && require('node:util').isDeepStrictEqual(JSON.parse(rest.join(' ')), JSON.parse(process.argv[3]));
    process.exit(same ? 0 : 1);
  " "${dir}/typescript.out" "${api}" "${TS_SNAPSHOT}" 2>/dev/null; then
    echo "${label}: snapshot from sources (${api}) matches the reference"
  else
    fail "${label}: snapshot from sources is WRONG: $(head -c 400 "${dir}/typescript.out")"; head -5 "${dir}/typescript.log"
  fi
  if [[ "${jest}" == "jest" ]]; then
    (cd "${dir}" && node_modules/.bin/jest --maxWorkers=2 --json --outputFile=jest.json >"${dir}/jest.log" 2>&1) || true
    # Expected: the root test is green, the gate registered 2 checks, "the snapshot matches" is red (no file).
    local summary
    summary="$(node -e "const r=require('${dir}/jest.json'); const a=r.testResults.flatMap((s)=>s.assertionResults); console.log(a.map((x)=>x.status+' '+x.title).join('|'))" 2>/dev/null || echo 'no report')"
    local expected='passed the package root works in the consumer|failed the snapshot matches the committed one (absent.json)|failed the sample did not degenerate: at least 1 contract(s)'
    if [[ "${summary}" == "${expected}" ]]; then
      echo "${label}: ts-jest and the gate behave as expected"
    else
      fail "${label}: ts-jest and the gate are WRONG: ${summary}"; grep -E 'TS[0-9]+|Cannot' "${dir}/jest.log" | head -5
    fi
  fi
  # The built CLI: a .cjs and a .mjs snapshot module, then verify.
  printf '%s' "${SNAP_CJS}" >"${dir}/snap.cjs"
  printf '%s' "${SNAP_MJS}" >"${dir}/snap.mjs"
  local kind
  for kind in cjs mjs; do
    if (cd "${dir}" && node_modules/.bin/contracts snapshot --from "snap.${kind}" --out "snap-${kind}.json" >"${dir}/cli-${kind}.log" 2>&1 \
      && node_modules/.bin/contracts verify --from "snap.${kind}" --snapshot "snap-${kind}.json" >>"${dir}/cli-${kind}.log" 2>&1); then
      echo "${label}: CLI with a .${kind} module is green"
    else
      fail "${label}: CLI with a .${kind} module is RED"; tail -3 "${dir}/cli-${kind}.log"
    fi
  done
}

# typescript 5.9: all module layouts and the gate with real jest.
run_case commonjs commonjs "" commonjs jest 5.9.3
run_case node16 node16 node16 commonjs jest 5.9.3
run_case nodenext nodenext nodenext commonjs jest 5.9.3
run_case bundler-esm esnext bundler module tsc-only 5.9.3
run_case nodenext-esm nodenext nodenext module tsc-only 5.9.3
# typescript 6.0, 7.0 (latest) and 7.1 beta: CJS and ESM: declarations by their tsc, runtime and snapshot by their compiler.
for typescript in 6.0.3 7.0.2 7.1.0-beta; do
  run_case "nodenext-ts${typescript}" nodenext nodenext commonjs tsc-only "${typescript}"
  run_case "nodenext-esm-ts${typescript}" nodenext nodenext module tsc-only "${typescript}"
  run_case "bundler-esm-ts${typescript}" esnext bundler module tsc-only "${typescript}"
done

if [[ "${failures}" -gt 0 ]]; then
  echo "consumer matrix: ${failures} red"
  exit 1
fi
echo "consumer matrix: all green"
