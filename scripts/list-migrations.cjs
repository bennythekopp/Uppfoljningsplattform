// Writes app/migration-list.ts with the names of all migration files, so the app knows which
// database version the code expects. Runs before every build; test-schema-versions checks it.
const fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..'),
  dir = path.join(root, 'netlify/database/migrations');
const names = fs
  .readdirSync(dir)
  .filter(f => f.endsWith('.sql'))
  .map(f => f.slice(0, -4))
  .sort();
const text = `// Genereras av scripts/list-migrations.cjs. Ändra inte för hand.\nexport const expectedMigrations=${JSON.stringify(names, null, 1)} as const;\n`;
const target = path.join(root, 'app/migration-list.ts');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== text) {
    console.error('app/migration-list.ts är inaktuell. Kör: node scripts/list-migrations.cjs');
    process.exit(1);
  }
} else fs.writeFileSync(target, text);
