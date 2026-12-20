import type {Locale} from '@/i18n/locales';

export function formatDays(locale: Locale, days: number) {
  return new Intl.NumberFormat(locale, {style:'unit', unit:'day', unitDisplay:'long'}).format(days);
}

type Copy = {
  title: string; intro: string; warning: string; unavailable: string;
  message: string; hint: string; duration: string; minutes: string; hours: string;
  required: string; password: string; tell: string; once: string; send: string; busy: string;
};

export const labels: Record<Locale, Copy> = {
  'zh-Hant': {
    title: '安全傳遞', intro: '有收件權限的同工都能看到你的姓名，只有一位同工能開啟訊息。',
    warning: '請勿傳送信用卡資料、銀行驗證碼或證件。', unavailable: '暫時無法確認會員資格，請稍後再試。',
    message: '傳遞內容', hint: '輸入要傳給同工的文字…', duration: '保留時間', minutes: ' 分鐘', hours: ' 小時',
    required: '必填', password: '解密密碼', tell: '請透過其他管道告知同工密碼。忘記密碼需重新傳送。',
    once: '訊息開啟或到期後會自動刪除。', send: '安全傳送', busy: '傳送中…'
  },
  'zh-Hans': {
    title: '安全传递', intro: '有接收权限的同工都能看到你的姓名，只有一位同工能打开消息。',
    warning: '请勿传送信用卡资料、银行验证码或证件。', unavailable: '暂时无法确认会员资格，请稍后再试。',
    message: '传递内容', hint: '输入要传给同工的文字…', duration: '保留时间', minutes: ' 分钟', hours: ' 小时',
    required: '必填', password: '解密密码', tell: '请通过其他渠道告知同工密码。忘记密码需重新传送。',
    once: '消息打开或到期后会自动删除。', send: '安全传送', busy: '传送中…'
  },
  en: {
    title: 'Secure transfer', intro: 'All authorized staff can see your name. Only one staff member can open your message.',
    warning: 'Do not send card details, bank codes or ID documents.', unavailable: 'Unable to verify membership. Try again later.',
    message: 'Message', hint: 'Enter a message for staff…', duration: 'Keep for', minutes: ' min', hours: ' hr',
    required: 'Required', password: 'Password', tell: 'Share the password separately. If lost, send a new message.',
    once: 'The message is deleted once it’s opened or expires.', send: 'Send securely', busy: 'Sending…'
  },
  ja: {
    title: '安全な送信', intro: '受信権限を持つスタッフに氏名が表示されます。メッセージを開けるのはそのうちの一人だけです。',
    warning: 'カード情報、銀行の認証コード、身分証は送らないでください。', unavailable: '会員資格を確認できません。再度お試しください。',
    message: '送信内容', hint: 'スタッフへのメッセージを入力…', duration: '保存期間', minutes: '分', hours: '時間',
    required: '必須', password: '復号用パスワード', tell: 'パスワードは別の方法で伝えてください。忘れた場合は再送が必要です。',
    once: 'メッセージは開封時または期限切れの際に自動で削除されます。', send: '安全に送信', busy: '送信中…'
  },
  ko: {
    title: '안전 전송', intro: '수신 권한이 있는 모든 담당자가 이름을 볼 수 있으며 한 명만 메시지를 열 수 있습니다.',
    warning: '카드 정보, 은행 인증 코드, 신분증은 보내지 마세요.', unavailable: '회원 자격을 확인할 수 없습니다. 다시 시도해 주세요.',
    message: '전송 내용', hint: '담당자에게 보낼 내용을 입력하세요…', duration: '보관 시간', minutes: '분', hours: '시간',
    required: '필수', password: '복호화 비밀번호', tell: '비밀번호는 별도로 알려 주세요. 분실 시 다시 보내야 합니다.',
    once: '메시지를 열거나 보관 기간이 끝나면 자동으로 삭제됩니다.', send: '안전 전송', busy: '전송 중…'
  }
};

export const receipts = {
  'zh-Hant': {
    checking:'正在確認傳送資格…', accessFailed:'暫時無法確認傳送資格，請稍後再試。',
    draftNotice:'切到背景或送出時會清除輸入內容。離開或重新整理本頁後，將無法再查詢或撤回這則訊息。',
    login:'登入後傳送', denied:'僅限有效會員傳送。', loading:'確認中…', failed:'傳送前發生錯誤，請重新輸入。',
    pending:'等待同工開啟訊息', claimed:'一次領取機會已用完，無法確認同工是否收到或閱讀。再次傳送前，請先聯絡同工。', expired:'已到期', revoked:'已撤回', unavailable:'訊息無法交付，已無法領取。再次傳送前，請先聯絡同工。',
    notSent:'訊息未送出。請確認登入狀態後重新輸入。',
    rejected:'系統拒絕了這次傳送。請稍後重新確認並輸入內容。', unknownExpired:'已到期，無法確認是否送達。再次傳送前，請先聯絡同工。',
    unknown:'結果尚未確認，請查詢狀態，勿重送。', status:'查詢狀態', revoke:'撤回', retry:'重新確認', another:'傳送另一則'
  },
  'zh-Hans': {
    checking:'正在确认传送资格…', accessFailed:'暂时无法确认传送资格，请稍后再试。',
    draftNotice:'切到后台或发送时会清除输入内容。离开或刷新本页后，将无法再查询或撤回这条消息。',
    login:'登录后传送', denied:'仅限有效会员传送。', loading:'确认中…', failed:'发送前发生错误，请重新输入。',
    pending:'等待同工打开消息', claimed:'一次领取机会已用完，无法确认同工是否收到或阅读。再次传送前，请先联系同工。', expired:'已到期', revoked:'已撤回', unavailable:'消息无法交付，已无法领取。再次传送前，请先联系同工。',
    notSent:'消息未送出。请确认登录状态后重新输入。',
    rejected:'系统拒绝了这次传送。请稍后重新确认并输入内容。', unknownExpired:'已到期，无法确认是否送达。再次传送前，请先联系同工。',
    unknown:'结果尚未确认，请查询状态，勿重送。', status:'查询状态', revoke:'撤回', retry:'重新确认', another:'传送另一则'
  },
  en: {
    checking:'Checking permission to send…', accessFailed:'Unable to check permission to send. Try again later.',
    draftNotice:'Sending or switching away clears your draft. Leaving or reloading this page ends your ability to check or revoke this message.',
    login:'Sign in to send', denied:'Only active members can send.', loading:'Checking…', failed:'Could not prepare the message. Enter it again.',
    pending:'Waiting for staff to open your message', claimed:'The one-time claim has been used. We cannot confirm delivery or reading. Please contact staff before sending again.', expired:'Expired', revoked:'Revoked', unavailable:'The message cannot be delivered or retrieved. Please contact staff before sending again.',
    notSent:'Message not sent. Check your sign-in status and re-enter your message.',
    rejected:'Message rejected. Check again later and re-enter your message.', unknownExpired:'Expired. Delivery is unknown. Please contact staff before sending again.',
    unknown:'Outcome unknown. Check status before sending anything else.', status:'Check status', revoke:'Revoke', retry:'Check again', another:'Send another'
  },
  ja: {
    checking:'送信資格を確認中…', accessFailed:'送信資格を確認できません。後でもう一度お試しください。',
    draftNotice:'送信時や画面を切り替えたときに入力内容が消去されます。このページを離れたり再読み込みしたりすると、送信状況の確認や取り消しができなくなります。',
    login:'ログインして送信', denied:'有効な会員のみ送信できます。', loading:'確認中…', failed:'送信の準備ができませんでした。再度入力してください。',
    pending:'スタッフの開封待ち', claimed:'受け取りの機会は使われました。到達や既読は確認できません。再送前にスタッフにご確認ください。', expired:'期限切れ', revoked:'取り消しました', unavailable:'メッセージを届けられず、もう受け取れません。再送前にスタッフにご確認ください。',
    notSent:'送信されませんでした。ログイン状態を確認し、入力し直してください。',
    rejected:'送信が拒否されました。後で再確認し、入力し直してください。', unknownExpired:'期限切れです。届いたかは確認できません。再送前にスタッフにご確認ください。',
    unknown:'結果が不明です。再送せずに状況を確認してください。', status:'状況を確認', revoke:'取り消す', retry:'再確認', another:'別のメッセージを送信'
  },
  ko: {
    checking:'전송 자격 확인 중…', accessFailed:'전송 자격을 확인할 수 없습니다. 나중에 다시 시도해 주세요.',
    draftNotice:'전송하거나 다른 화면으로 전환하면 입력한 내용이 지워집니다. 이 페이지를 떠나거나 새로 고치면 상태 확인 및 전송 취소가 불가능합니다.',
    login:'로그인하여 전송', denied:'유효한 회원만 전송할 수 있습니다.', loading:'확인 중…', failed:'전송을 준비하지 못했습니다. 다시 입력해 주세요.',
    pending:'담당자가 메시지를 열기를 기다리는 중', claimed:'일회성 수신 기회가 사용되었습니다. 전달 또는 열람 여부를 확인할 수 없습니다. 다시 보내기 전에 담당자에게 확인하세요.', expired:'만료됨', revoked:'취소됨', unavailable:'메시지를 전달할 수 없으며 더 이상 받을 수 없습니다. 다시 보내기 전에 담당자에게 확인하세요.',
    notSent:'전송되지 않았습니다. 로그인 상태를 확인한 후 다시 입력하세요.',
    rejected:'전송이 거부되었습니다. 나중에 다시 확인하고 입력해 주세요.', unknownExpired:'만료되었습니다. 전달 여부를 확인할 수 없습니다. 다시 보내기 전에 담당자에게 확인하세요.',
    unknown:'결과를 알 수 없습니다. 다시 보내지 말고 상태를 확인하세요.', status:'상태 확인', revoke:'취소', retry:'다시 확인', another:'새 메시지 전송'
  }
};
