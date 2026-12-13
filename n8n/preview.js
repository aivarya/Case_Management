// Local preview: node n8n/preview.js daily.json out.html  (runs build-email.js as n8n would)
const fs = require('fs');
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const code = fs.readFileSync(__dirname + '/build-email.js', 'utf8');
const $input = { first: () => ({ json: data }) };
const [{ json }] = new Function('$input', code)($input);
fs.writeFileSync(process.argv[3], json.html);
console.log(json.subject);
