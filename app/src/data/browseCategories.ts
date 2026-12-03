import { makeCoverSvg } from '../utils/artwork';

export interface BrowseCategory {
  id: string;
  name: string;
  query: string;
  color: string;
  imageUrl: string;
}

export const BROWSE_CATEGORIES: BrowseCategory[] = [
  {
    id: 'music',
    name: 'Trending Hits',
    query: 'latest top hits songs',
    color: '#dc148c',
    imageUrl: makeCoverSvg('Trending Hits', 'Live Charts', '#84003c', '#18181c', '#efc278', 'orb'),
  },
  {
    id: 'telugu',
    name: 'Telugu Hits',
    query: 'telugu latest songs',
    color: '#6d2932',
    imageUrl: makeCoverSvg('Telugu Hits', 'Tollywood', '#6d2932', '#141418', '#dfa750', 'wave'),
  },
  {
    id: 'hindi',
    name: 'Hindi & Bollywood',
    query: 'hindi latest songs',
    color: '#6b2b4a',
    imageUrl: makeCoverSvg('Bollywood', 'Hindi Hits', '#6b2b4a', '#141418', '#efc278', 'prism'),
  },
  {
    id: 'tamil',
    name: 'Tamil Hits',
    query: 'tamil latest songs',
    color: '#214e4a',
    imageUrl: makeCoverSvg('Tamil Hits', 'Kollywood', '#214e4a', '#121518', '#5eead4', 'vinyl'),
  },
  {
    id: 'electronic',
    name: 'Electronic',
    query: 'electronic dance music hits',
    color: '#006450',
    imageUrl: makeCoverSvg('Electronic', 'Club & Bass', '#006450', '#121518', '#34d399', 'grid'),
  },
  {
    id: 'chill',
    name: 'Chill & Lo-Fi',
    query: 'chill lofi instrumental beats',
    color: '#1e3264',
    imageUrl: makeCoverSvg('Chill & Lo-Fi', 'Late Night', '#1e3264', '#12141a', '#93c5fd', 'wave'),
  },
  {
    id: 'indie',
    name: 'Indie & Acoustic',
    query: 'indie acoustic hits',
    color: '#b06239',
    imageUrl: makeCoverSvg('Indie & Acoustic', 'Unplugged', '#b06239', '#161312', '#fdba74', 'orb'),
  },
  {
    id: 'pop',
    name: 'Global Pop',
    query: 'english pop hits',
    color: '#274060',
    imageUrl: makeCoverSvg('Global Pop', 'World Charts', '#274060', '#121418', '#f4f1ea', 'prism'),
  },
];

export const categoryById: Record<string, BrowseCategory> = Object.fromEntries(
  BROWSE_CATEGORIES.map((c) => [c.id, c])
);
