# Contributing

The most useful thing you can do is test on a real U1. Follow the [test plan](docs/TESTERS.md) in order and [report each step](https://github.com/LSUDOKO/printonto/issues/new?template=u1-test.yml), also when it fails.

## Change the code

You need Node 22.12 or newer. The browser tests need Chrome, the firmware tests need Docker.

```sh
npm install
npm run dev                          # the website, reloads when you save
npm test                             # solver, files, command line
npm run build && npm run test:site   # the website in a real browser
```

If you change anything in `src/core`, run the firmware tests too and commit the new evidence:

```sh
npm run firmware:build
npm run evidence
```

| Folder | What is in it |
| --- | --- |
| `src/core` | Solver, file makers and safety check. No user interface, runs in Node and in the browser |
| `src/site` | The website |
| `src/cli.ts` | The command line |
| `firmware-check` | Snapmaker's firmware in Docker with a virtual object |
| `scripts` | Evidence, browser tests, films and pictures |
| `docs/evidence` | Results of every test run. The website and the documents read their numbers from here |

## Rules

- **Safety first.** A file that could hit the object, the bed or the user's hands must be refused, not warned about. Add a broken example to the tests for every new rule in `check.ts`.
- **No number without a source.** Every number in the documents comes from `docs/evidence` or has a link in [CLAIMS.md](docs/CLAIMS.md).
- **Say what is simulated.** Nothing may read as if it was printed on a real U1 until it was.
- The website makes no request to any other server.

By contributing you agree that your work is published under [GPL-3.0](LICENSE).
