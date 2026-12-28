// The languages added in step 8: each sample holds known mistakes, and each clean one must stay clean.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse } from '../src/analysis/analyse.ts';
import { checkMore, moreCpp, moreJava } from '../src/analysis/more.ts';
import { hasGrammar, parse } from '../src/analysis/parse.ts';
import { languageOf, type Language } from '../src/languages.ts';

const BAD: Record<string, { code: string; expect: string[] }> = {
  'main.go': {
    code: `package main

import (
	"fmt"
	"os"
	"os/exec"
	"crypto/md5"
)

func read(name string, db *DB) {
	data, _ := os.ReadFile(name)
	err := save(data)
	if err != nil {
	}
	for i := 0; i < 3; i++ {
		f := open(i)
		defer f.Close()
	}
	exec.Command("sh", "-c", "ls "+name)
	db.Query("SELECT * FROM users WHERE name = '" + name + "'")
	md5.New()
}
`,
    expect: ['ignored-error', 'empty-error', 'defer-in-loop', 'system-command', 'sql-injection', 'weak-hash', 'unused-import'],
  },
  'lib.rs': {
    code: `fn read(name: &str) -> String {
    let text = std::fs::read_to_string(name).unwrap();
    let q = format!("SELECT * FROM users WHERE name = '{}'", name);
    unsafe { danger(); }
    dbg!(&q);
    todo!();
}
`,
    expect: ['unwrap', 'sql-injection', 'unsafe', 'debug', 'todo-macro'],
  },
  'Shop.cs': {
    code: `using System;
class Shop {
    async void Save() { await Task.Delay(1); }
    void Load(string name) {
        var c = new SqlCommand("SELECT * FROM users WHERE name = '" + name + "'");
        try { Go(); } catch (Exception e) { }
        try { Go(); } catch (IOException ex) { throw ex; }
        var x = GetAsync(1).Result;
        MD5.Create();
    }
}
`,
    expect: ['async-void', 'sql-injection', 'empty-catch', 'rethrow', 'blocking-async', 'weak-hash'],
  },
  'index.php': {
    code: `<?php
echo $_GET['name'];
$r = mysqli_query($c, "SELECT * FROM users WHERE name = '$name'");
eval($code);
if ($x == null) { var_dump($x); }
include $_GET['page'];
system($command);
`,
    expect: ['xss', 'sql-injection', 'eval', 'loose-equals', 'debug', 'include', 'system-command'],
  },
  'App.kt': {
    code: `fun load(name: String?): Int {
    val left = 1
    val size = name!!.length
    try { go() } catch (e: Exception) { }
    GlobalScope.launch { go() }
    db.rawQuery("SELECT * FROM users WHERE name = '$name'", null)
    return size
}
`,
    expect: ['unused-variable', 'not-null', 'empty-catch', 'global-scope', 'sql-injection'],
  },
  'App.swift': {
    code: `func load(name: String?) -> Int {
    let size = name!.count
    let data = try! read()
    do { try go() } catch { }
    print(size)
    return size
}
`,
    expect: ['force-unwrap', 'force-try', 'empty-catch', 'debug'],
  },
  'data.sql': {
    code: `DELETE FROM users;
SELECT * FROM orders;
SELECT id FROM a, b;
SELECT id FROM users WHERE name = NULL;
SELECT id FROM users WHERE name LIKE '%ann';
CREATE TABLE notes (body text);
INSERT INTO notes VALUES ('it''s; fine');
`,
    expect: ['no-where', 'select-star', 'cross-join', 'equals-null', 'leading-wildcard', 'no-key', 'insert-order'],
  },
  'page.html': {
    code: `<html><body>
<img src="a.png">
<button></button>
<input type="text">
<h1>Hi</h1><h3>There</h3>
<div onclick="go()">x</div>
<p id="a"></p><p id="a"></p>
</body></html>
`,
    expect: ['img-alt', 'no-name', 'no-label', 'heading-order', 'click-div', 'same-id', 'html-lang', 'title', 'viewport'],
  },
  'style.css': {
    code: `.a { color: red !important; font-size: 9px; }
.b { }
.a { color: blue; }
.c:focus { outline: none; }
.d { width: 900px; }
`,
    expect: ['important', 'tiny-text', 'empty-rule', 'same-selector', 'no-focus', 'fixed-width'],
  },
  Dockerfile: {
    code: `FROM node
ENV API_KEY=abc
COPY . .
RUN npm install
CMD node server.js
`,
    expect: ['latest', 'root', 'secret-env', 'cache', 'shell-form'],
  },
  'package.json': { code: '{ "dependencies": { "left": "*" } }\n', expect: ['any-version'] },
  'broken.json': { code: '{ "a": 1, }\n', expect: ['json'] },
  'deploy.yml': { code: 'image: redis\nprivileged: true\nimage: redis\n', expect: ['latest', 'privileged', 'same-key'] },
  'Main.java': {
    code: `class Main {
    public int count;
    public boolean equals(Object o) { return true; }
    void go(java.util.List<String> names, int x) throws Exception {
        for (String n : names) { names.remove(n); }
        switch (x) { case 1: go(names, 2); case 2: break; }
        FileReader r = new FileReader("a");
    }
}
`,
    expect: ['public-field', 'equals-hashcode', 'change-while-looping', 'fall-through', 'not-closed'],
  },
  'main.cpp': {
    code: `#include <vector>
#define SQUARE(x) x * x
class Base { public: virtual void go(); };
int sum(std::vector<int> v) {
    int total;
    for (int i = 0; i <= v.size(); i++) { total += v[i]; }
}
int* leak() { int x = 1; return &x; }
`,
    expect: ['macro', 'virtual-destructor', 'no-return', 'by-value', 'off-by-one', 'uninitialised', 'return-local'],
  },
};

const CLEAN: Record<string, string> = {
  'main.go': `package main

import "fmt"

func add(a, b int) int {
	return a + b
}

func main() {
	total, err := parse("1")
	if err != nil {
		fmt.Println("failed", err)
		return
	}
	fmt.Println(add(total, 2))
}
`,
  'lib.rs': `pub fn add(a: i32, b: i32) -> i32 {
    a + b
}

#[cfg(test)]
mod tests {
    #[test]
    fn adds() {
        let n: i32 = "3".parse().unwrap();
        assert_eq!(super::add(1, 2), n);
    }
}
`,
  'Shop.cs': `using System;

class Shop
{
    public int Total(int a, int b)
    {
        using var reader = new StreamReader("a");
        return a + b;
    }
}
`,
  'index.php': `<?php
function greet(string $name): string
{
    return "Hello " . htmlspecialchars($name);
}
echo greet($_GET['name'] ?? '');
`,
  'App.kt': `fun add(a: Int, b: Int): Int {
    val total = a + b
    return total
}
`,
  'App.swift': `func add(a: Int, b: Int) -> Int {
    guard a > 0 else { return b }
    return a + b
}
`,
  'data.sql': `CREATE TABLE notes (id bigint PRIMARY KEY, body text);
UPDATE notes SET body = NULL WHERE id = 1; -- delete from nothing;
SELECT id FROM notes WHERE body IS NULL;
`,
  'page.html': `<!doctype html>
<html lang="en"><head><title>Hi</title><meta name="viewport" content="width=device-width"></head>
<body><h1>Hi</h1><label for="n">Name</label><input id="n"><img src="a.png" alt="A cat"><button>Go</button></body></html>
`,
  'style.css': `.a { color: red; }
@media (max-width: 600px) { .a { color: blue; } }
`,
  Dockerfile: `FROM node:22-alpine AS build
COPY package.json ./
RUN npm ci
COPY . .
FROM build
USER node
CMD ["node", "server.js"]
`,
  'package.json': '{ "dependencies": { "left": "^1.0.0" } }\n',
  'deploy.yml': 'image: redis:7\nname: a\n',
};

// The names of the rules that spoke up.
async function rulesFor(fileName: string, content: string): Promise<string[]> {
  const file = { fileName, language: languageOf(fileName)!, content };
  const root = hasGrammar(file.language) ? (await parse(file)).rootNode : null;
  const found: string[] = [];
  if (file.language === 'java') moreJava(root!, content, (id) => found.push(id));
  else if (file.language === 'cpp') moreCpp(root!, content, (id) => found.push(id));
  else found.push(...checkMore(file, root).map((h) => h.rule));
  return found;
}

test('every language is recognised by its file name', () => {
  const names: Record<string, Language> = { 'a.go': 'go', 'a.rs': 'rust', 'a.cs': 'csharp', 'a.php': 'php', 'a.kt': 'kotlin', 'a.swift': 'swift', 'a.sql': 'sql', 'a.html': 'html', 'a.css': 'css', 'x/Dockerfile': 'docker', 'package.json': 'config', '.env': 'config', 'requirements.txt': 'config' };
  for (const [name, language] of Object.entries(names)) assert.equal(languageOf(name), language, name);
});

for (const [fileName, { code, expect }] of Object.entries(BAD)) {
  test(`finds the mistakes in ${fileName}`, async () => {
    const rules = new Set(await rulesFor(fileName, code));
    assert.deepEqual(expect.filter((r) => !rules.has(r)), [], `found only ${[...rules].join(', ')}`);
  });
}
for (const [fileName, content] of Object.entries(CLEAN)) {
  test(`says nothing wrong about clean ${fileName}`, async () => {
    const report = await analyse([{ fileName, language: languageOf(fileName)!, content }], []);
    assert.deepEqual(report.findings.map((f) => `${f.issue}:${f.line}`), []);
  });
}
test('functions and calls are read in the new languages', async () => {
  const files = { 'a.go': 'package a\nfunc one() { two() }\nfunc two() {}\n', 'a.rs': 'fn one() { two(); }\nfn two() {}\n', 'A.cs': 'class A { void One() { Two(); } void Two() { } }\n', 'a.php': '<?php\nfunction one() { two(); }\nfunction two() {}\n', 'a.kt': 'fun one() { two() }\nfun two() { }\n', 'a.swift': 'func one() { two() }\nfunc two() { }\n' };
  for (const [fileName, content] of Object.entries(files)) {
    const report = await analyse([{ fileName, language: languageOf(fileName)!, content }], []);
    const s = report.report;
    assert.equal(s.functions.length, 2, fileName);
    assert.equal(s.calls.length, 1, `${fileName} calls`);
  }
});
