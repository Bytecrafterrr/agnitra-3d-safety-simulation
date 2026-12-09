import { readFile, writeFile, access } from 'node:fs/promises';

const sourceHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const portableDir = new URL('../portable/', import.meta.url);
const scriptTag = '<script type="module" src="/src/main.js"></script>';

if (!sourceHtml.includes(scriptTag)) {
  throw new Error('The app entry point was not found; portable HTML was not generated.');
}

const cssUrl = new URL('agnitra.css', portableDir);
const jsUrl = new URL('agnitra.iife.js', portableDir);
await Promise.all([access(jsUrl), access(cssUrl)]);
const [css, js] = await Promise.all([
  readFile(cssUrl, 'utf8'),
  readFile(jsUrl, 'utf8'),
]);

const portableHtml = sourceHtml
  .replace('</head>', '    <link rel="stylesheet" href="./agnitra.css" />\n  </head>')
  .replace(scriptTag, '<script defer src="./agnitra.iife.js"></script>');

await writeFile(new URL('index.html', portableDir), portableHtml, 'utf8');

const standaloneHtml = sourceHtml
  .replace('</head>', () => `    <style>\n${css}\n    </style>\n  </head>`)
  .replace(scriptTag, () => `<script>\n${js}\n</script>`);

await writeFile(new URL('../AGNITRA-Website.html', import.meta.url), standaloneHtml, 'utf8');
console.log('Portable browser app written to portable/index.html');
console.log('Standalone browser app written to AGNITRA-Website.html');
