# CodeVerity for VS Code

1. Make a key in CodeVerity under Settings, Connections.
2. Install the extension: `code --install-extension codeverity.vsix`
3. Open the command menu and choose "CodeVerity: Sign in with a key". The key is kept in the safe
   storage of VS Code, never in a settings file.
4. Open a file and choose "CodeVerity: Check this file".

Problems are underlined and listed under Problems. Where a fix was tested, the light bulb applies it.

Settings: `codeverity.server` (the address), `codeverity.onSave` (check on every save) and
`codeverity.private` (delete the code after the automatic checks, on by default).

There is nothing to compile. To make the `.vsix` file again, run `node pack.mjs` in this folder.
