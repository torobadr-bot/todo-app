const fs = require('fs');
const path = require('path');

const apiBase = process.env.API_BASE || '';
const content = `window.API_BASE=${JSON.stringify(apiBase)};\n`;
fs.writeFileSync(path.join(__dirname, 'public', 'api-config.js'), content);
console.log('Netlify build: API_BASE set to ' + (apiBase || '(empty — same-origin)'));
