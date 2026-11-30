import { LegalDocumentView } from '@/features/legal/legal-document-view';
import { terms } from '@/features/legal/documents';

export default function TermsScreen() {
  return (
    <LegalDocumentView doc={terms} other={{ href: '/legal/community-guidelines', label: 'Community Guidelines' }} />
  );
}
