const en = {
  title: 'Live chat',
  open: 'Show chat',
  close: 'Close chat',
  latest: 'Jump to latest',
  placeholder: 'Chat…',
  send: 'Send',
  pending: 'Sending…',
  reconnect: 'Reconnecting…',
  failed: 'Message could not be confirmed.',
  limited: 'Please wait before sending again.',
  muted: 'You cannot send a message in this chat.',
  member: 'Member',
  options: 'Chat options',
  times: 'Show timestamps',
  emoji: 'Choose an emoji',
};
const zh = {
  title: '聊天室',
  open: '顯示聊天室',
  close: '關閉聊天室',
  latest: '跳到最新',
  placeholder: '發表訊息…',
  send: '送出',
  pending: '傳送中…',
  reconnect: '重新連線中…',
  failed: '尚未確認訊息是否送達。',
  limited: '發言太快，請稍後再試。',
  muted: '目前無法在這個聊天室發言。',
  member: '會員',
  options: '聊天室選項',
  times: '顯示時間戳記',
  emoji: '選擇表情符號',
};

export function chatLabels(locale: string) {
  return locale === 'zh-Hans'
    ? {
        ...zh,
        title: '聊天室',
        open: '显示聊天室',
        close: '关闭聊天室',
        latest: '跳到最新',
        placeholder: '发送消息…',
        send: '发送',
        pending: '发送中…',
        reconnect: '正在重新连接…',
        failed: '尚未确认消息是否送达。',
        limited: '发送太快，请稍后再试。',
        muted: '目前无法发言。',
        member: '会员',
        options: '聊天室选项',
        times: '显示时间戳',
        emoji: '选择表情',
      }
    : locale === 'ja'
      ? {
          ...en,
          title: 'チャット',
          open: 'チャットを表示',
          close: 'チャットを閉じる',
          latest: '最新のメッセージへ',
          placeholder: 'メッセージを入力…',
          send: '送信',
          pending: '送信中…',
          reconnect: '再接続中…',
          failed: '送信を確認できませんでした。',
          limited: '少し待ってから送信してください。',
          muted: '現在メッセージを送信できません。',
          member: 'メンバー',
          options: 'チャットの設定',
          times: '時刻を表示',
          emoji: '絵文字を選択',
        }
      : locale === 'ko'
        ? {
            ...en,
            title: '실시간 채팅',
            open: '채팅 표시',
            close: '채팅 닫기',
            latest: '최신 메시지로',
            placeholder: '메시지 입력…',
            send: '보내기',
            pending: '전송 중…',
            reconnect: '다시 연결 중…',
            failed: '전송 여부를 확인할 수 없습니다.',
            limited: '잠시 후 다시 보내세요.',
            muted: '현재 메시지를 보낼 수 없습니다.',
            member: '회원',
            options: '채팅 설정',
            times: '시간 표시',
            emoji: '이모티콘 선택',
          }
        : locale.startsWith('zh')
          ? zh
          : en;
}
