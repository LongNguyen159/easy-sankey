interface ReleaseNoteSection {
  title: string;
  bullets: readonly string[];
  photo?: { src: string; alt: string };
}

export const releaseNoteIntro =
  'Sync your finances through Google Drive, open Easy Sankey in your browser, or add an expense from your phone. The desktop app still works offline.';

export const releaseNoteSections: readonly ReleaseNoteSection[] = [
  {
    title: 'Google Drive sync',
    bullets: [
      'Connect Google Drive in desktop Settings to keep your entries, categories, and budgets in sync across devices. You can keep using the desktop app offline, and Drive sync is optional.',
      'See when your data last synced. If both copies have changed, compare additions, edits, and deletions before choosing which copy to keep. You can also pause sync and decide later.',
    ],
  },
  {
    title: 'Easy Sankey on the web',
    bullets: [
      'Sign in with Google to use Easy Sankey in a browser. Google Drive is the web app’s single source for your data. Use the same Google account on desktop and web to open the same finances.',
      'Get back to your saved workspace while the app checks Google Drive for newer changes in the background.',
    ],
  },
  {
    title: 'A layout built for phones',
    bullets: [
      'Use the bottom navigation to switch views and tap Add to record an income or expense. Tap an entry to edit it or check its amount history, and swipe to delete it.',
      'See your month at a glance with a compact summary, budget cards, and recent entries. Manage categories and recurring entries from the mobile layout.',
      'Use Reveal in list from an entry to jump to it and highlight it, even when it’s outside the recent entries shown on the home screen.',
    ],
  },
  {
    title: 'Review recurring entry changes',
    bullets: [
      'Preview additions, updates, and deletions before updating the current month from your recurring list. Changed fields are highlighted, and comparisons stack on narrow screens.',
      'When applying recurring entries on mobile, review duplicates and choose how to handle them before applying the changes.',
    ],
  },
  {
    title: 'Charts, search, and everyday improvements',
    bullets: [
      'Open entries directly from the Sankey chart, including when you expand the chart into a dialog. Small pointer movements are treated as clicks, making chart items easier to select.',
      'Search keeps the previous results visible while it updates, so the results panel stays steady as you type.',
      'The app prioritises the current month at startup and loads other data as needed. Settings, menus, and controls have a refreshed look in light and dark mode.',
    ],
  },
];
