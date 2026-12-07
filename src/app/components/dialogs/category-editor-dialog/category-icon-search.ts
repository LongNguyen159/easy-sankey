const concepts = [
  {
    terms: ['friends', 'people', 'hang out', 'hangout', 'hangouts', 'meet up', 'meetup', 'catch up', 'social gathering'],
    icons: ['groups', 'group', 'diversity_3', 'forum', 'chat_bubble', 'local_cafe', 'local_bar', 'nightlife'],
  },
  {
    terms: ['night out', 'going out', 'nightlife'],
    icons: ['nightlife', 'local_bar', 'wine_bar', 'sports_bar', 'local_activity'],
  },
  {
    terms: ['fun', 'leisure', 'outing'],
    icons: ['emoji_emotions', 'sentiment_very_satisfied', 'local_activity', 'nightlife', 'theaters', 'sports_esports', 'interests'],
  },
];

const ignoredWords = new Set(['a', 'an', 'and', 'for', 'the', 'with']);

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function isOneEditAway(query: string, word: string): boolean {
  if (query.length < 4 || Math.abs(query.length - word.length) > 1) return false;

  const shorter = query.length <= word.length ? query : word;
  const longer = query.length <= word.length ? word : query;
  let index = 0;
  while (index < shorter.length && shorter[index] === longer[index]) index++;

  if (shorter.length !== longer.length) {
    return shorter.slice(index) === longer.slice(index + 1);
  }

  return shorter.slice(index + 1) === longer.slice(index + 1) ||
    (shorter[index] === longer[index + 1] && shorter[index + 1] === longer[index] &&
      shorter.slice(index + 2) === longer.slice(index + 2));
}

export function createCategoryIconSearch(
  groups: ReadonlyArray<{ name: string; icons: readonly string[] }>,
  labels: Readonly<Record<string, string>>,
  keywords: Readonly<Record<string, string>>,
): (value: string) => string[] | null {
  const index = groups.flatMap(group => group.icons.map(icon => {
    const name = normalize(icon);
    const label = normalize(labels[icon] ?? icon);
    const fields = [
      { text: label, weight: 12 },
      { text: name, weight: 11 },
      ...concepts.flatMap(concept => {
        const position = concept.icons.indexOf(icon);
        return position < 0 ? [] : concept.terms.map(text => ({ text, weight: position < 3 ? 9 : 6 }));
      }),
      { text: normalize(keywords[icon] ?? ''), weight: 7 },
      { text: normalize(group.name), weight: 3 },
    ].filter(field => field.text).map(field => ({ ...field, words: field.text.split(' ') }));

    return { icon, fields };
  }));

  return value => {
    const query = normalize(value);
    if (!query) return null;
    const tokens = query.split(' ').filter(token => !ignoredWords.has(token));
    if (!tokens.length) return [];

    return index.map(({ icon, fields }) => {
      const phraseScore = Math.max(0, ...fields.map(({ text, weight }) => {
        if (text === query) return weight + 20;
        return ` ${text} `.includes(` ${query} `) ? weight : 0;
      }));
      const tokenScores = tokens.map(token => Math.max(0, ...fields.map(({ words, weight }) => {
        if (words.includes(token)) return weight;
        if (token.length >= 2 && words.some(word => word.startsWith(token))) return weight * 0.6;
        return words.some(word => isOneEditAway(token, word)) ? weight * 0.25 : 0;
      })));

      return {
        icon,
        score: tokenScores.every(score => score > 0) ? phraseScore + tokenScores.reduce((sum, score) => sum + score, 0) : 0,
      };
    }).filter(result => result.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(result => result.icon);
  };
}
