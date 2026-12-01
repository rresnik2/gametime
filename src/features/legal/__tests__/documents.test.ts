// Node APIs are fine here: this test runs in Jest, not in the app. @types/node comes with Jest.
/// <reference types="node" />

import fs from 'node:fs';
import path from 'node:path';

import { DRAFT_NOTICE, legalDocuments, toMarkdown } from '../documents';

describe('legal documents', () => {
  it.each(legalDocuments.map((doc) => [doc.slug, doc] as const))(
    'docs/legal/%s.md matches the app (run `npm run legal:docs` if this fails)',
    (slug, doc) => {
      const file = path.join(__dirname, '../../../../docs/legal', `${slug}.md`);
      expect(fs.readFileSync(file, 'utf8')).toBe(toMarkdown(doc));
    },
  );

  it('marks both documents as an unreviewed class-project draft', () => {
    expect(DRAFT_NOTICE).toMatch(/class-project draft/i);
    expect(DRAFT_NOTICE).toMatch(/not been reviewed by a lawyer/i);
    for (const doc of legalDocuments) expect(toMarkdown(doc)).toContain(DRAFT_NOTICE);
  });

  it('states the age rules from decision 005', () => {
    const all = legalDocuments.map(toMarkdown).join('\n');
    expect(all).toMatch(/13 or older/);
    expect(all).toMatch(/16 or older to (stream|go live)/);
  });

  it('has no empty sections', () => {
    for (const doc of legalDocuments) {
      for (const section of doc.sections) expect(section.blocks.length).toBeGreaterThan(0);
    }
  });
});
