# Security policy

contracts decides whether a writer and a reader in different repositories still agree. A
vulnerability is a payload that a reader accepts although its contract refuses it, a
compatibility check that reports compatible for a change that breaks the other side, or a
snapshot or config file that makes the CLI or the Jest gate run code or touch files outside
the project.

## Reporting

Please report vulnerabilities privately through GitHub: the **Security** tab of this repository,
**Report a vulnerability** (a private security advisory). Do not open a public issue or pull request
for a payload or change that gets through a check.

A useful report says which version, which entry point (snapshot, compatibility check, versioned
read, the CLI or the Jest gate), the schema source (Zod or TypeScript) with its version, and the
smallest schemas and payload that show it.

## What to expect

- An acknowledgement within 7 days.
- A fix, or an explanation of why the behaviour is intended, within 30 days of the acknowledgement;
  a limit the README documents is not a vulnerability unless the report shows the documentation is
  wrong.
- A release with a CHANGELOG entry that credits the reporter, unless they ask not to be named, and a
  published advisory once the fixed version is on npm.

## Supported versions

Only the latest release on npm gets fixes. The package is pre-1.0, so a fix may come in a minor
version that changes the API; such a version has a **Migration** section in the CHANGELOG.
