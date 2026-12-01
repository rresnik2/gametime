/**
 * GameTime's Terms of Service and Community Guidelines (P2-DES-03, #34).
 *
 * This file is the single source: the app renders it (`src/app/legal/`), and
 * `npm run legal:docs` writes the same text to `docs/legal/*.md`. A Jest test fails when the
 * Markdown is out of date. Keep this file free of imports so Node can load it directly.
 */

export type LegalBlock = { kind: 'p'; text: string } | { kind: 'list'; items: string[] };
export type LegalSection = { heading: string; blocks: LegalBlock[] };
export type LegalDocument = {
  /** Route segment under /legal and the Markdown file name under docs/legal. */
  slug: 'terms' | 'community-guidelines';
  title: string;
  updated: string;
  sections: LegalSection[];
};

export const DRAFT_NOTICE =
  'Class-project draft. GameTime is a student project, and this text has not been reviewed by a lawyer.';

const p = (text: string): LegalBlock => ({ kind: 'p', text });
const list = (...items: string[]): LegalBlock => ({ kind: 'list', items });

export const terms: LegalDocument = {
  slug: 'terms',
  title: 'Terms of Service',
  updated: 'Nov 30, 2026',
  sections: [
    {
      heading: 'The short version',
      blocks: [
        p(
          'GameTime is a place to watch and stream live gaming. You must be 13 or older to have an account and 16 or older to stream. Follow the Community Guidelines, keep your account to yourself, and only stream what you are allowed to stream. If you break these rules, we can remove content, end streams or close accounts.',
        ),
      ],
    },
    {
      heading: 'Who can use GameTime',
      blocks: [
        list(
          'You must be at least 13 years old to create an account. We ask for your birth date when you sign up, and we do not create an account for anyone younger.',
          'You must be at least 16 years old to go live.',
          'If you are under the age of adulthood where you live, a parent or guardian should agree to these terms with you.',
          'Watching without an account is allowed. Chatting, following, reacting, reporting and streaming need an account.',
        ),
      ],
    },
    {
      heading: 'Your account',
      blocks: [
        list(
          'Give a real birth date and an email address you can use. Your birth date is private: it is never shown on your profile or to other users.',
          'Your username, bio, avatar, favorite games and the people you follow can be seen by anyone.',
          'Keep your password to yourself. You are responsible for what happens on your account.',
          'Pick a username that follows the Community Guidelines. Usernames can appear on streams, for example when you join a game from the stream.',
          'One person per account. Do not pretend to be someone else.',
        ),
      ],
    },
    {
      heading: 'Streaming',
      blocks: [
        list(
          'Only stream games and other content that you have the right to share. Most games allow streaming; check a game\'s own rules if you are unsure.',
          'Do not stream other people without their permission, and never stream someone\'s private information.',
          'Keep your stream key secret. Anyone who has it can stream as you. You can reset it at any time.',
          'GameTime can end a stream that breaks these terms or the Community Guidelines.',
        ),
      ],
    },
    {
      heading: 'What you post',
      blocks: [
        p(
          'You own what you stream and write. By posting it on GameTime, you let GameTime show it to other users in the app and on the web while it is live, and keep the records it needs to run the service and handle reports.',
        ),
        p('You are responsible for what you post. Do not post anything that breaks the law or the Community Guidelines.'),
      ],
    },
    {
      heading: 'Your data',
      blocks: [
        list(
          'We store your email address, birth date, username and profile, who you follow and block, your chat messages, reactions and reports, and information about your streams.',
          'We use it to run GameTime: to sign you in, check your age, show the feed and handle reports. We do not sell it, and we do not show ads.',
          'Your block list and your reports are private.',
          'GameTime runs on outside services (Supabase for accounts and data, a video provider for streams, Vercel for the website), which store data on our behalf.',
        ),
      ],
    },
    {
      heading: 'Reports and enforcement',
      blocks: [
        p(
          'Anyone with an account can report a stream, a user or a chat message. The GameTime team reviews reports and can remove content, end a stream, or suspend or close an account. How reports work is explained in the Community Guidelines.',
        ),
        p('If you think we made a mistake, ask the GameTime team to take another look.'),
      ],
    },
    {
      heading: 'Leaving GameTime',
      blocks: [
        p(
          'You can stop using GameTime at any time. When account deletion is available in Settings, deleting your account removes your profile and ends any live stream first.',
        ),
      ],
    },
    {
      heading: 'No guarantees',
      blocks: [
        p(
          'GameTime is a student project. It may be slow, change, go offline or lose data, and it is provided as it is, without promises that it will always work.',
        ),
      ],
    },
    {
      heading: 'Changes to these terms',
      blocks: [
        p(
          'We may update these terms. The date at the top shows the latest version. If a change matters, we will tell you in the app before it applies.',
        ),
      ],
    },
  ],
};

export const communityGuidelines: LegalDocument = {
  slug: 'community-guidelines',
  title: 'Community Guidelines',
  updated: 'Nov 30, 2026',
  sections: [
    {
      heading: 'Be someone people want to watch with',
      blocks: [
        p(
          'GameTime is for people aged 13 and up, so keep streams, chat and profiles suitable for a teenage audience. These rules apply to streams, chat, usernames, bios, avatars and anything you send to a stream, such as a game action.',
        ),
      ],
    },
    {
      heading: 'Not allowed',
      blocks: [
        list(
          'Harassment and bullying: insults aimed at a person, piling on, threats, or telling someone to hurt themselves.',
          'Hate: attacking people for their race, ethnicity, nationality, religion, disability, sex, gender identity, sexual orientation or age.',
          'Sexual content of any kind, including nudity and sexual comments. Anything sexual involving a minor is reported to the authorities.',
          'Violence and danger: real violence, threats, or showing or encouraging self-harm, dangerous stunts or drug use.',
          'Private information: sharing anyone\'s address, phone number, school, passwords or other personal details, including your own.',
          'Scams and spam: phishing links, fake giveaways, selling accounts, flooding chat, or asking people for money or passwords.',
          'Pretending to be someone else, including other streamers or the GameTime team.',
          'Cheating tools, hacks or anything else that breaks the law or another game\'s rules in a way that harms other players.',
        ),
      ],
    },
    {
      heading: 'Streaming',
      blocks: [
        list(
          'You must be 16 or older to go live.',
          'Stream games. Violent or mature scenes inside a game are allowed when they are part of normal play, but keep the camera and your own words within these rules.',
          'Do not stream people who have not agreed to it.',
          'You are responsible for your chat. Use the chat filters for your streams, and block people who break the rules.',
        ),
      ],
    },
    {
      heading: 'If you see something wrong',
      blocks: [
        list(
          'Report it. You can report a stream (from the "…" menu on the stream), a user (from their profile) or a chat message (press and hold it), and say what happened.',
          'Block people you do not want to hear from. We do not tell them. Their chat is hidden for you and their streams leave your feed.',
          'If someone is in danger right now, contact your local emergency services first.',
        ),
      ],
    },
    {
      heading: 'What happens after a report',
      blocks: [
        list(
          'The person you report is not told who reported them.',
          'The GameTime team reviews reports. GameTime is a small student project, so reviews are not around the clock.',
          'Depending on what happened, we may do nothing, remove a message, end a stream, or suspend or close an account. Serious or repeated breaks lead to a ban.',
        ),
      ],
    },
  ],
};

export const legalDocuments = [terms, communityGuidelines] as const;

/** The document as Markdown, as written to docs/legal/<slug>.md. */
export function toMarkdown(doc: LegalDocument): string {
  const out = [
    `<!-- Generated by \`npm run legal:docs\` from src/features/legal/documents.ts. Edit that file, not this one. -->`,
    '',
    `# GameTime ${doc.title}`,
    '',
    `> **${DRAFT_NOTICE}**`,
    '',
    `Last updated: ${doc.updated}`,
  ];
  for (const section of doc.sections) {
    out.push('', `## ${section.heading}`);
    for (const block of section.blocks) {
      out.push('');
      if (block.kind === 'p') out.push(block.text);
      else out.push(...block.items.map((item) => `- ${item}`));
    }
  }
  return out.join('\n') + '\n';
}
