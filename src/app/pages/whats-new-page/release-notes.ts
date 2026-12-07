interface ReleaseNoteSection {
  title: string;
  bullets: readonly string[];
  photo?: { src: string; alt: string };
}

export const releaseNoteIntro =
  'Find a past transaction without remembering the month, adjust a budget without changing past months, and see how your spending has changed over the last year.';

export const releaseNoteSections: readonly ReleaseNoteSection[] = [
  {
    title: 'Find and reuse transactions',
    bullets: [
      'Use Search in the top bar to find entries across all months. Select a result to jump to the entry and highlight it.',
      'Right-click an entry and choose Reveal in chart to see where it fits in your Sankey diagram.',
      'Copy, cut, and paste entries between months from the right-click menu.',
      'Get suggestions as you type an entry name. Press Tab to accept the first suggestion.',
    ],
  },
  {
    title: 'Track savings and adjust budgets',
    bullets: [
      'Record contributions using the Investment entry type. Cash surplus shows what you have left after spending and investing. Total savings adds your investment contributions back in.',
      'Change a recurring budget from a month you choose, or adjust just one month. Past months keep their original limits.',
      'See how much cash you’d have left if you used the rest of your budgets.',
    ],
  },
  {
    title: 'See what changed in your spending',
    bullets: [
      'In Finance Manager, choose Last 12 months or pick a custom range. If the selected range has no data, the app shows an available range instead.',
      'See which spending categories changed most between months. Click a category in Category Trends to see its history with the selected month highlighted.',
      'View category trends as bars or a stacked area chart, and explore your spending breakdown as a treemap.',
      'Forecasts are shaded on the charts. If the selected period has too little data, the app tells you how many months are needed.',
    ],
  },
  {
    title: 'Privacy and everyday improvements',
    bullets: [
      'Choose Hide sensitive data from the app menu to mask figures before sharing your screen.',
      'On macOS, drag the window from the top bar. The bar also takes up less space as you scroll.',
      'New entries appear at the top, and backup filenames include a timestamp.',
      'Improved dark-mode readability and fixed a flicker when closing month pickers.',
    ],
  },
];
