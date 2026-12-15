/* build: src/app.jsx -> assets/app.js, Tailwind -> assets/app.css,
   copy React UMD -> assets/vendor/, then stamp ?v=<hash> in index.html (cache busting) */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const p = (...a) => path.join(root, ...a);
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);

fs.mkdirSync(p('assets', 'vendor'), { recursive: true });

esbuild.buildSync({
    entryPoints: [p('src', 'app.jsx')],
    outfile: p('assets', 'app.js'),
    loader: { '.jsx': 'jsx' },
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    target: ['es2017'],
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'warning',
});

execFileSync(process.execPath, [
    path.join(path.dirname(require.resolve('tailwindcss/package.json')), 'lib', 'cli.js'),
    '-c', p('tailwind.config.js'), '-i', p('src', 'input.css'), '-o', p('assets', 'app.css'), '--minify',
], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

for (const f of ['react.production.min.js', 'react-dom.production.min.js']) {
    const pkg = f.startsWith('react-dom') ? 'react-dom' : 'react';
    fs.copyFileSync(path.join(path.dirname(require.resolve(`${pkg}/package.json`)), 'umd', f), p('assets', 'vendor', f));
}

const html = fs.readFileSync(p('index.html'), 'utf8');
const out = html
    .replace(/assets\/app\.js\?v=[\w]+/, `assets/app.js?v=${hash(p('assets', 'app.js'))}`)
    .replace(/assets\/app\.css\?v=[\w]+/, `assets/app.css?v=${hash(p('assets', 'app.css'))}`);
if (out !== html) fs.writeFileSync(p('index.html'), out);

for (const f of ['assets/app.js', 'assets/app.css', 'assets/vendor/react.production.min.js', 'assets/vendor/react-dom.production.min.js'])
    console.log(f.padEnd(44), (fs.statSync(p(f)).size / 1024).toFixed(1) + ' KB');
