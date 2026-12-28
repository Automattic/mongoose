# Security Policy

## Supported Versions

Security fixes are released for the versions listed in the [version support policy](https://mongoosejs.com/docs/version-support.html). Versions past their end-of-life date do not receive security fixes.

## Reporting a Vulnerability

Please do not report security vulnerabilities in public GitHub issues, discussions, or pull requests.

Report them privately using [GitHub private vulnerability reporting](https://github.com/Automattic/mongoose/security/advisories/new). To do so, go to the **Security** tab of this repository and select **Report a vulnerability**.

Please include:

- The affected Mongoose version(s) and Node.js and MongoDB versions.
- A description of the issue and its impact.
- A minimal proof of concept or reproduction steps.
- Any suggested fix, if you have one.

We will acknowledge your report, work with you to confirm and fix the issue, and credit you in the published advisory if you wish.

## Scope

Mongoose is expected to be used with application code that validates untrusted input. Reports that depend on passing unsanitized, attacker-controlled objects as query filters (for example, [query selector injection](https://mongoosejs.com/docs/api/mongoose.html#Mongoose.prototype.sanitizeFilter()) when `sanitizeFilter` is not enabled) are generally application-level issues and not vulnerabilities in Mongoose. If you are unsure whether something qualifies, report it privately and we will help triage.

For general bugs and hardening suggestions that do not have a security impact, please open a regular [GitHub issue](https://github.com/Automattic/mongoose/issues).
