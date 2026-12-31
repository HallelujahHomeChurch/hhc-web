import type {Locale} from '@/i18n/locales';

export const catalogLabels = {
  'zh-Hant': {
    upcoming: '預告暫時無法載入。',
    switchToVideos: '可切換到「{videos}」觀看。',
    live: '直播暫時無法載入。',
    recordings: '錄影暫時無法載入。',
    moreRecordings: '暫時無法載入更多錄影。',
    moreUpcoming: '暫時無法載入更多預告。',
  },
  'zh-Hans': {
    upcoming: '预告暂时无法加载。',
    switchToVideos: '可切换到“{videos}”观看。',
    live: '直播暂时无法加载。',
    recordings: '录影暂时无法加载。',
    moreRecordings: '暂时无法加载更多录影。',
    moreUpcoming: '暂时无法加载更多预告。',
  },
  en: {
    upcoming: 'Upcoming broadcasts are temporarily unavailable.',
    switchToVideos: 'Switch to {videos} to watch recordings.',
    live: 'Live broadcasts are temporarily unavailable.',
    recordings: 'Recordings are temporarily unavailable.',
    moreRecordings: 'Could not load more recordings.',
    moreUpcoming: 'Could not load more upcoming broadcasts.',
  },
  ja: {
    upcoming: '配信予定を読み込めません。',
    switchToVideos: '「{videos}」に切り替えると録画を視聴できます。',
    live: 'ライブ配信を読み込めません。',
    recordings: '動画を読み込めません。',
    moreRecordings: '続きの動画を読み込めません。',
    moreUpcoming: '続きの配信予定を読み込めません。',
  },
  ko: {
    upcoming: '예정된 방송을 불러올 수 없습니다.',
    switchToVideos: '녹화 영상을 보려면 ‘{videos}’ 탭을 선택하세요.',
    live: '실시간 방송을 불러올 수 없습니다.',
    recordings: '녹화 영상을 불러올 수 없습니다.',
    moreRecordings: '녹화 영상을 더 불러올 수 없습니다.',
    moreUpcoming: '예정된 방송을 더 불러올 수 없습니다.',
  },
} satisfies Record<Locale, Record<string, string>>;
