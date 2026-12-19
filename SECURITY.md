# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.1.x` | Yes |
| `< 0.1.0` | No |

## Reporting a Vulnerability

Please **do not** report undisclosed security vulnerabilities through public GitHub Issues or Pull Requests.

Instead, report vulnerabilities privately through GitHub's built-in **Private Vulnerability Reporting** workflow:

1. Navigate to the **Security** tab of this repository on GitHub.
2. Click **Report a vulnerability** (`Advisories` → `New draft security advisory`).
3. Include affected package(s) (`@reactor/core`, `@reactor/builtins`, or `@reactor/cli`), reproduction steps or a minimal proof-of-concept workspace, and potential impact.

You can expect an initial acknowledgment within **7 days** and a status update or remediation plan once triage is complete.

## Security Model & Trust Boundaries

`reactor-ts` is a local, offline static analysis and traceability linter:

- **No network telemetry or remote execution**: Default `@reactor/core`, `@reactor/builtins`, and `@reactor/cli` make zero network requests.
- **Local Git subprocess boundary**: In Git mode (`input-git` and `paired-diff`), `reactor` invokes the system `git` binary via argument arrays (without shell interpolation) inside the target `--root` directory. Running `reactor` on an untrusted repository directory carries the same local filesystem and `.git/config` trust considerations as running `git status` or `git diff` in that directory.
- **Configuration & Markdown parsing**: `reactor.toml`, `.reactor/ledger.toml`, and Markdown frontmatter are parsed strictly as data (`Bun.TOML.parse` and lightweight frontmatter parsing) without evaluating embedded code.
