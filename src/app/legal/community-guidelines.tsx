import { LegalDocumentView } from '@/features/legal/legal-document-view';
import { communityGuidelines } from '@/features/legal/documents';

export default function CommunityGuidelinesScreen() {
  return <LegalDocumentView doc={communityGuidelines} other={{ href: '/legal/terms', label: 'Terms of Service' }} />;
}
