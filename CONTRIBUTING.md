# Contributing to Diffy

Thanks for your interest in improving Diffy. Contributions of bug reports, documentation, tests, and code are welcome.

## Before you start

- Search existing issues and pull requests before opening a new one.
- For a substantial or user-visible change, open an issue first to discuss the approach.
- For security concerns, follow [SECURITY.md](SECURITY.md) instead of filing a public issue.
- Do not include real file contents, clipboard data, or other sensitive information in issues, pull requests, or test fixtures. Use small synthetic examples.

## Development setup

Install Node.js 22.13+ (or 20.19+) and run:

```powershell
npm install
npm run dev
```

The development server binds to `127.0.0.1`. For browser tests, install Chromium once:

```powershell
npx playwright install chromium
```

## Making changes

- Keep changes focused and preserve the documented browser-only handling of source files and clipboard text.
- Add or update tests for behavior changes. Prefer synthetic, minimal fixtures.
- Update the README when changing user-visible behavior, supported inputs, limits, or development commands.
- Run the checks relevant to your change before opening a pull request:

```powershell
npm run lint
npm test
npm run test:e2e
npm run build
```

The end-to-end suite requires Chromium. If a check cannot be run, say so and explain why in the pull request.

## Pull requests

- Describe the problem and the change, including any relevant tradeoffs.
- Link related issues and provide steps to verify user-visible changes.
- Include screenshots for visual changes when practical; do not include sensitive source data.
- Keep each pull request focused and respond constructively to review feedback.

By submitting a contribution, you agree that it may be distributed under the repository's [MIT License](LICENSE).
