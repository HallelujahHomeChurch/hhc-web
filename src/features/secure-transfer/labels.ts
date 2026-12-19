import type {Locale} from '@/i18n/locales';

type Copy = {
  title: string; intro: string; warning: string; unavailable: string;
  message: string; hint: string; duration: string; minutes: string; hours: string;
  extra: string; password: string; tell: string; once: string; send: string; busy: string;
};

export const labels: Record<Locale, Copy> = {
  'zh-Hant': {
    title: '安全傳遞', intro: '有收件權限的同工都能看到你的姓名，僅限一人領取內容。',
    warning: '請勿傳送信用卡資料、銀行驗證碼或證件。', unavailable: '暫時無法收件，請稍後再試。',
    message: '傳遞內容', hint: '輸入要傳給同工的文字…', duration: '保留時間', minutes: ' 分鐘', hours: ' 小時',
    extra: '額外設定解密密碼', password: '解密密碼', tell: '請透過其他管道告知同工密碼。忘記密碼需重新傳送。',
    once: '領取或到期後，訊息自動刪除', send: '安全傳送', busy: '傳送中…'
  },
  'zh-Hans': {
    title: '安全传递', intro: '有接收权限的同工都能看到你的姓名，只有一人能领取内容。',
    warning: '请勿传送信用卡资料、银行验证码或证件。', unavailable: '暂时无法接收，请稍后再试。',
    message: '传递内容', hint: '输入要传给同工的文字…', duration: '保留时间', minutes: ' 分钟', hours: ' 小时',
    extra: '额外设置解密密码', password: '解密密码', tell: '请通过其他渠道告知同工密码。忘记密码需重新传送。',
    once: '领取或到期后，消息自动删除', send: '安全传送', busy: '传送中…'
  },
  en: {
    title: 'Secure transfer', intro: 'All authorized staff can see your name. Only one can claim the message.',
    warning: 'Do not send card details, bank codes or ID documents.', unavailable: 'No receiver is available. Try again later.',
    message: 'Message', hint: 'Enter a message for staff…', duration: 'Keep for', minutes: ' min', hours: ' hr',
    extra: 'Protect with a password', password: 'Password', tell: 'Share the password separately. If lost, send a new message.',
    once: 'Deleted when claimed or expired', send: 'Send securely', busy: 'Sending…'
  },
  ja: {
    title: '安全な送信', intro: '受信権限を持つスタッフに氏名が表示されます。受け取れるのは一人だけです。',
    warning: 'カード情報、銀行の認証コード、身分証は送らないでください。', unavailable: '現在受信できません。後でもう一度お試しください。',
    message: '送信内容', hint: 'スタッフへのメッセージを入力…', duration: '保存期間', minutes: '分', hours: '時間',
    extra: 'パスワードを追加', password: '復号用パスワード', tell: 'パスワードは別の方法で伝えてください。忘れた場合は再送が必要です。',
    once: '受取時または期限切れで自動削除', send: '安全に送信', busy: '送信中…'
  },
  ko: {
    title: '안전 전송', intro: '수신 권한이 있는 모든 담당자가 이름을 볼 수 있으며 한 명만 내용을 받을 수 있습니다.',
    warning: '카드 정보, 은행 인증 코드, 신분증은 보내지 마세요.', unavailable: '지금은 수신할 수 없습니다. 나중에 다시 시도해 주세요.',
    message: '전송 내용', hint: '담당자에게 보낼 내용을 입력하세요…', duration: '보관 시간', minutes: '분', hours: '시간',
    extra: '비밀번호 추가', password: '복호화 비밀번호', tell: '비밀번호는 별도로 알려 주세요. 분실 시 다시 보내야 합니다.',
    once: '수신하거나 만료되면 자동 삭제', send: '안전 전송', busy: '전송 중…'
  }
};
