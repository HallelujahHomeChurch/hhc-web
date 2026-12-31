import type {Locale} from '@/i18n/locales';

export function formatDays(locale: Locale, days: number) {
  return new Intl.NumberFormat(locale, {style:'unit', unit:'day', unitDisplay:'long'}).format(days);
}

type Copy = {
  title: string; intro: string; unavailable: string;
  message: string; hint: string; duration: string; minutes: string; hours: string;
  required: string; password: string; tell: string; retention: string; send: string; busy: string;
};

export const labels: Record<Locale, Copy> = {
  'zh-Hant': {
    title: '加密訊息', intro: '有收件權限的同工都能看到你的姓名，取得密碼後可在期限內多次開啟訊息。',
    unavailable: '暫時無法確認會員資格，請稍後再試。',
    message: '訊息內容', hint: '輸入要傳給同工的文字…', duration: '保留時間', minutes: ' 分鐘', hours: ' 小時',
    required: '必填', password: '解密密碼', tell: '請透過其他管道告知同工密碼。忘記密碼需重新傳送。',
    retention: '撤回或到期後，訊息會自動刪除', send: '安全傳送', busy: '傳送中…'
  },
  'zh-Hans': {
    title: '加密消息', intro: '有接收权限的同工都能看到你的姓名，取得密码后可在期限内多次打开消息。',
    unavailable: '暂时无法确认会员资格，请稍后再试。',
    message: '消息内容', hint: '输入要传给同工的文字…', duration: '保留时间', minutes: ' 分钟', hours: ' 小时',
    required: '必填', password: '解密密码', tell: '请通过其他渠道告知同工密码。忘记密码需重新传送。',
    retention: '撤回或到期后，消息会自动删除', send: '安全传送', busy: '传送中…'
  },
  en: {
    title: 'Encrypted messages', intro: 'Authorized staff can see your name and reopen the message with the password until it expires.',
    unavailable: 'Unable to verify membership. Try again later.',
    message: 'Message', hint: 'Enter a message for staff…', duration: 'Keep for', minutes: ' min', hours: ' hr',
    required: 'Required', password: 'Password', tell: 'Share the password separately. If lost, send a new message.',
    retention: 'Deleted when revoked or expired', send: 'Send securely', busy: 'Sending…'
  },
  ja: {
    title: '暗号化メッセージ', intro: '受信権限のあるスタッフには氏名が表示され、期限内はパスワードで何度でも開けます。',
    unavailable: '会員資格を確認できません。再度お試しください。',
    message: '送信内容', hint: 'スタッフへのメッセージを入力…', duration: '保存期間', minutes: '分', hours: '時間',
    required: '必須', password: '復号用パスワード', tell: 'パスワードは別の方法で伝えてください。忘れた場合は再送が必要です。',
    retention: '取り消しまたは期限切れで自動削除', send: '安全に送信', busy: '送信中…'
  },
  ko: {
    title: '암호화 메시지', intro: '수신 권한이 있는 담당자는 이름을 볼 수 있으며 만료 전까지 비밀번호로 여러 번 열 수 있습니다.',
    unavailable: '회원 자격을 확인할 수 없습니다. 다시 시도해 주세요.',
    message: '전송 내용', hint: '담당자에게 보낼 내용을 입력하세요…', duration: '보관 시간', minutes: '분', hours: '시간',
    required: '필수', password: '복호화 비밀번호', tell: '비밀번호는 별도로 알려 주세요. 분실 시 다시 보내야 합니다.',
    retention: '취소 또는 만료 시 자동 삭제', send: '안전 전송', busy: '전송 중…'
  }
};

export const receipts = {
  'zh-Hant': {
    sentToast:'訊息已傳送', revokedToast:'訊息已撤回', revoking:'撤回中…', dismiss:'關閉通知',
    cancelled:'未送出。請確認內容後再按一次「安全傳送」。',
    checking:'正在確認傳送資格…', accessFailed:'暫時無法確認傳送資格，請稍後再試。',
    draftNotice:'切到背景後，草稿與密碼最多保留 1 分鐘。重新整理或離開本頁會清除草稿。',
    login:'登入後傳送', denied:'僅限有效會員傳送。', loading:'確認中…', failed:'傳送前發生錯誤，請稍後再試。',
    pending: '已傳送，期限內可用原密碼重開。', claimed:'一次領取機會已用完，無法確認同工是否收到或閱讀。再次傳送前，請先聯絡同工。', expired:'已到期', revoked:'已撤回', unavailable:'訊息無法交付，已無法領取。再次傳送前，請先聯絡同工。',
    notSent:'訊息未送出，請確認登入狀態後再試。',
    rejected:'系統拒絕了這次傳送，請確認資料與登入狀態。', unknownExpired:'已到期，無法確認是否送達。再次傳送前，請先聯絡同工。',
    unknown:'結果尚未確認，請查詢狀態，勿重送。', status:'查詢狀態', revoke:'撤回', retry:'重新確認', another:'傳送另一則'
  },
  'zh-Hans': {
    sentToast:'消息已发送', revokedToast:'消息已撤回', revoking:'撤回中…', dismiss:'关闭通知',
    cancelled:'未发送。请确认内容后再按一次「安全传送」。',
    checking:'正在确认传送资格…', accessFailed:'暂时无法确认传送资格，请稍后再试。',
    draftNotice:'切到后台后，草稿和密码最多保留 1 分钟。刷新或离开本页会清除草稿。',
    login:'登录后传送', denied:'仅限有效会员传送。', loading:'确认中…', failed:'发送前发生错误，请稍后再试。',
    pending: '已发送，期限内可用原密码重新打开。', claimed:'一次领取机会已用完，无法确认同工是否收到或阅读。再次传送前，请先联系同工。', expired:'已到期', revoked:'已撤回', unavailable:'消息无法交付，已无法领取。再次传送前，请先联系同工。',
    notSent:'消息未发送，请确认登录状态后重试。',
    rejected:'系统拒绝了这次发送，请确认资料与登录状态。', unknownExpired:'已到期，无法确认是否送达。再次传送前，请先联系同工。',
    unknown:'结果尚未确认，请查询状态，勿重送。', status:'查询状态', revoke:'撤回', retry:'重新确认', another:'传送另一则'
  },
  en: {
    sentToast:'Message sent', revokedToast:'Message revoked', revoking:'Revoking…', dismiss:'Dismiss notification',
    cancelled:'Not sent. Review your message and select Send securely again.',
    checking:'Checking permission to send…', accessFailed:'Unable to check permission to send. Try again later.',
    draftNotice:'Draft and password are kept for up to one minute in the background. Reloading or leaving clears them.',
    login:'Sign in to send', denied:'Only active members can send.', loading:'Checking…', failed:'Could not prepare the message. Try again later.',
    pending: 'Sent. Staff can reopen with the same password until expiry.', claimed:'The one-time claim has been used. We cannot confirm delivery or reading. Please contact staff before sending again.', expired:'Expired', revoked:'Revoked', unavailable:'The message cannot be delivered or retrieved. Please contact staff before sending again.',
    notSent:'Message not sent. Check your sign-in status and try again.',
    rejected:'Message rejected. Check your input and sign-in status.', unknownExpired:'Expired. Delivery is unknown. Please contact staff before sending again.',
    unknown:'Outcome unknown. Check status before sending anything else.', status:'Check status', revoke:'Revoke', retry:'Check again', another:'Send another'
  },
  ja: {
    sentToast:'送信しました', revokedToast:'送信を取り消しました', revoking:'取り消し中…', dismiss:'通知を閉じる',
    cancelled:'未送信です。内容を確認して、もう一度送信してください。',
    checking:'送信資格を確認中…', accessFailed:'送信資格を確認できません。後でもう一度お試しください。',
    draftNotice:'バックグラウンドでは下書きとパスワードを最長1分間保持します。再読み込みやページ移動で消去されます。',
    login:'ログインして送信', denied:'有効な会員のみ送信できます。', loading:'確認中…', failed:'送信の準備ができませんでした。後で再試行してください。',
    pending: '送信済み。期限内は同じパスワードで再度開けます。', claimed:'受け取りの機会は使われました。到達や既読は確認できません。再送前にスタッフにご確認ください。', expired:'期限切れ', revoked:'取り消しました', unavailable:'メッセージを届けられず、もう受け取れません。再送前にスタッフにご確認ください。',
    notSent:'送信されませんでした。ログイン状態を確認して再試行してください。',
    rejected:'送信が拒否されました。入力内容とログイン状態をご確認ください。', unknownExpired:'期限切れです。届いたかは確認できません。再送前にスタッフにご確認ください。',
    unknown:'結果が不明です。再送せずに状況を確認してください。', status:'状況を確認', revoke:'取り消す', retry:'再確認', another:'別のメッセージを送信'
  },
  ko: {
    sentToast:'메시지를 전송했습니다', revokedToast:'메시지 전송을 취소했습니다', revoking:'취소 중…', dismiss:'알림 닫기',
    cancelled:'전송되지 않았습니다. 내용을 확인한 후 다시 전송하세요.',
    checking:'전송 자격 확인 중…', accessFailed:'전송 자격을 확인할 수 없습니다. 나중에 다시 시도해 주세요.',
    draftNotice:'백그라운드에서는 초안과 비밀번호가 최대 1분간 유지됩니다. 새로고침하거나 페이지를 떠나면 삭제됩니다.',
    login:'로그인하여 전송', denied:'유효한 회원만 전송할 수 있습니다.', loading:'확인 중…', failed:'전송을 준비하지 못했습니다. 나중에 다시 시도하세요.',
    pending: '전송 완료. 만료 전까지 같은 비밀번호로 다시 열 수 있습니다.', claimed:'일회성 수신 기회가 사용되었습니다. 전달 또는 열람 여부를 확인할 수 없습니다. 다시 보내기 전에 담당자에게 확인하세요.', expired:'만료됨', revoked:'취소됨', unavailable:'메시지를 전달할 수 없으며 더 이상 받을 수 없습니다. 다시 보내기 전에 담당자에게 확인하세요.',
    notSent:'전송되지 않았습니다. 로그인 상태를 확인하고 다시 시도하세요.',
    rejected:'전송이 거부되었습니다. 입력 내용과 로그인 상태를 확인하세요.', unknownExpired:'만료되었습니다. 전달 여부를 확인할 수 없습니다. 다시 보내기 전에 담당자에게 확인하세요.',
    unknown:'결과를 알 수 없습니다. 다시 보내지 말고 상태를 확인하세요.', status:'상태 확인', revoke:'취소', retry:'다시 확인', another:'새 메시지 전송'
  }
};
