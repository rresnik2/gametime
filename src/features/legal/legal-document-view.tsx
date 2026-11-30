import { Link, Stack } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { colors, fonts, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { DRAFT_NOTICE, type LegalDocument } from './documents';

type Props = {
  doc: LegalDocument;
  /** The other legal document, linked at the end. */
  other: { href: '/legal/terms' | '/legal/community-guidelines'; label: string };
};

/** One legal document as a scrolling screen, with the draft notice on top (P2-DES-03). */
export function LegalDocumentView({ doc, other }: Props) {
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: doc.title,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.displayMedium },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.notice} accessibilityRole="summary">
          <AppText variant="caption" color="mint">
            {DRAFT_NOTICE}
          </AppText>
        </View>
        <AppText variant="caption" color="textSecondary">
          Last updated {doc.updated}
        </AppText>
        {doc.sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <AppText variant="heading" accessibilityRole="header">
              {section.heading}
            </AppText>
            {section.blocks.map((block, i) =>
              block.kind === 'p' ? (
                <AppText key={i} color="textSecondary">
                  {block.text}
                </AppText>
              ) : (
                <View key={i} style={styles.list}>
                  {block.items.map((item) => (
                    <View key={item} style={styles.item}>
                      <AppText color="textSecondary" accessibilityElementsHidden importantForAccessibility="no">
                        •
                      </AppText>
                      <AppText color="textSecondary" style={styles.itemText}>
                        {item}
                      </AppText>
                    </View>
                  ))}
                </View>
              ),
            )}
          </View>
        ))}
        <Link href={other.href} asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={`Read the ${other.label}`} style={styles.otherLink}>
            <AppText color="primary">Read the {other.label}</AppText>
          </Pressable>
        </Link>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  body: {
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  notice: {
    borderWidth: 1,
    borderColor: colors.mint,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  section: { gap: spacing.sm },
  list: { gap: spacing.sm },
  item: { flexDirection: 'row', gap: spacing.sm },
  itemText: { flex: 1 },
  otherLink: { minHeight: minTouchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
});
