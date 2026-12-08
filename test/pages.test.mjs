import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const publicPages = ['index.html', 'deploy.html', 'guide.html', 'status.html'];

test('public website is split into independent pages with a shared shell', async () => {
  for (const page of publicPages) {
    const html = await fs.readFile(path.join(root, page), 'utf8');
    assert.match(html, /data-site-header/, page + ' must mount the shared header');
    assert.match(html, /data-site-footer/, page + ' must mount the shared footer');
    assert.match(html, /assets\/css\/site\.css/, page + ' must use the public site stylesheet');
    assert.match(html, /<script type="module" src="\/assets\/js\//, page + ' must load a page module');
    assert.doesNotMatch(html, /<script type="module">/, page + ' must not embed page logic inline');
    assert.match(html, /id="main-content"/, page + ' must provide a main content landmark');
  }
});

test('all internal page links resolve to a checked-in page', async () => {
  for (const page of [...publicPages, 'console.html']) {
    const html = await fs.readFile(path.join(root, page), 'utf8');
    for (const match of html.matchAll(/href="\/([^"#?]+\.html)"/g)) {
      await fs.access(path.join(root, match[1]));
    }
  }
});

test('shared components and page modules are present', async () => {
  const paths = [
    'components/site-header.js',
    'components/site-footer.js',
    'components/provider-card.js',
    'assets/js/site-shell.js',
    'assets/js/home.js',
    'assets/js/deploy.js',
    'assets/js/status.js',
    'assets/css/site.css'
  ];
  for (const item of paths) await fs.access(path.join(root, item));
});

test('public pages do not load the operator console application bundle', async () => {
  for (const page of publicPages) {
    const html = await fs.readFile(path.join(root, page), 'utf8');
    assert.doesNotMatch(html, /<script[^>]+src="\/app\.js"/, page + ' must not load the operator console bundle');
  }
});
