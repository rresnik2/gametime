// Writes docs/legal/<slug>.md from src/features/legal/documents.ts, the single source for the
// Terms of Service and Community Guidelines (P2-DES-03). Run: npm run legal:docs
// Node 24 loads the .ts file directly (type stripping); keep that file free of imports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { legalDocuments, toMarkdown } = await import(path.join(root, 'src/features/legal/documents.ts'));

for (const doc of legalDocuments) {
  const file = path.join(root, 'docs/legal', `${doc.slug}.md`);
  fs.writeFileSync(file, toMarkdown(doc));
  console.log(`wrote ${path.relative(root, file)}`);
}
