# CodeVerity in the terminal

Needs Node 20 or newer. There is nothing to install.

```
node codeverity.mjs login          # the key comes from Settings, Connections
node codeverity.mjs check src      # files or folders
node codeverity.mjs check --staged # what is about to be committed
node codeverity.mjs hook install   # run in a Git project: checks before every commit
```

To type `codeverity` in place of `node codeverity.mjs`, run `npm link` in this folder.

- Without `--ai`, only the automatic checks run. With it, the AI looks too and your daily limit counts.
- What Git ignores is left out, and so are `node_modules` and similar folders.
- Exit code 0: fine. 1: something serious was found. 2: it could not be checked.
- In a build server, set `CODEVERITY_KEY` and `CODEVERITY_URL` in place of `login`.
- The hook only stops a commit when it found something serious. If the server cannot be reached, the
  commit goes ahead and a line says that it was not checked.
