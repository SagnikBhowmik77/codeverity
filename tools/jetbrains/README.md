# CodeVerity for IntelliJ IDEA, PyCharm, WebStorm and the others

**Not built or tried yet.** This is the source of the plugin. Building it needs Java 21 and Gradle,
and the computer it was written on has neither.

To build it: `gradle buildPlugin` in this folder. The result is a ZIP in `build/distributions`.
Install that under Settings, Plugins, the gear, "Install Plugin from Disk".

Then use Tools, CodeVerity: first "Sign In with a Key", then "Check This File". Problems are
underlined, and the text appears when the mouse is over them. The key is kept in the password safe of
the IDE. The code is deleted from the server right after the checks, and the AI is not asked.
