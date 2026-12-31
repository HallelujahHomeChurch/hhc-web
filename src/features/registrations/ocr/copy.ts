import type {ProductLocale} from '@/i18n/locales';

export const copy = {
  'zh-Hant': ['選擇護照照片', '送出時同步至會員資料', '辨識中，可繼續填寫。', '照片已選好，請核對護照資料。', '照片已選好，未能辨識，請手動填寫。', '請選 16 MB 以內的 JPG 或 PNG，或手動填寫。', '移除照片'],
  'zh-Hans': ['选择护照照片', '提交时同步至会员资料', '识别中，可继续填写。', '已选好照片，请核对护照资料。', '已选好照片，未能识别，请手动填写。', '请选择 16 MB 以内的 JPG 或 PNG，或手动填写。', '移除照片'],
  en: ['Choose passport photo', 'Saved to your profile on submission.', 'Reading passport… You can keep filling in other fields.', 'Photo selected. Check your passport details.', 'Photo selected. Enter the details manually as the scan failed.', 'Choose a JPG or PNG up to 16 MB or enter the details manually.', 'Remove photo'],
  ja: ['パスポートの写真を選択', '送信時に会員情報に保存します。', '読み取り中です。他の項目は入力できます。', '写真を選択しました。内容をご確認ください。', '写真を選択しました。読み取れないため手入力してください。', '16 MB 以下の JPG または PNG を選ぶか、手入力してください。', '写真を削除'],
  ko: ['여권 사진 선택', '제출할 때 회원 정보에 저장합니다.', '여권 인식 중입니다. 다른 항목을 계속 입력하세요.', '사진을 선택했습니다. 여권 정보를 확인하세요.', '사진을 선택했지만 인식하지 못했습니다. 직접 입력하세요.', '16 MB 이하의 JPG 또는 PNG를 선택하거나 직접 입력하세요.', '사진 삭제'],
} satisfies Record<ProductLocale, [string, string, string, string, string, string, string]>;

export const partialCopy = {
  'zh-Hant': '僅辨識出護照號碼及效期。請核對資料，並依護照填寫英文姓名及連字號。',
  'zh-Hans': '仅识别出护照号码和有效期。请核对资料，并按护照填写英文姓名和连字符。',
  en: 'Only the passport number and expiry were read. Check your passport and enter the printed name, including hyphens.',
  ja: '旅券番号と有効期限のみ読み取れました。内容を確認し、氏名はハイフンも含め旅券どおりに入力してください。',
  ko: '여권 번호와 만료일만 인식했습니다. 내용을 확인하고 여권에 인쇄된 영문 이름을 하이픈까지 입력하세요.',
} satisfies Record<ProductLocale, string>;

export const retainedCopy = {
  'zh-Hant': '更換失敗，已保留上一張照片。請選 16 MB 以內的 JPG 或 PNG。',
  'zh-Hans': '更换失败，已保留上一张照片。请选择 16 MB 以内的 JPG 或 PNG。',
  en: 'The previous photo was kept. Choose a JPG or PNG up to 16 MB.',
  ja: '以前の写真を保持しました。16 MB 以下の JPG または PNG を選択してください。',
  ko: '이전 사진을 유지했습니다. 16 MB 이하의 JPG 또는 PNG를 선택하세요.',
} satisfies Record<ProductLocale, string>;

export const lightingCopy = {
  'zh-Hant': {glare: '可能有反光，可換角度重拍或手動填寫。', shadow: '可能有陰影，可移到亮處重拍或手動填寫。'},
  'zh-Hans': {glare: '可能有反光，可换角度重拍或手动填写。', shadow: '可能有阴影，可移到亮处重拍或手动填写。'},
  en: {glare: 'Possible glare. Try another angle or enter details manually.', shadow: 'Possible shadow. Try even lighting or enter details manually.'},
  ja: {glare: '反射の可能性があります。角度を変えて撮り直すか、手入力してください。', shadow: '影の可能性があります。明るい場所で撮り直すか、手入力してください。'},
  ko: {glare: '빛이 반사된 것 같아요. 각도를 바꿔 다시 찍거나 직접 입력하세요.', shadow: '그림자가 진 것 같아요. 밝은 곳에서 다시 찍거나 직접 입력하세요.'},
};

export const scanCopy = {
  'zh-Hant': {send: '傳送辨識', permission: '傳送即確認已取得本人或監護人同意。', auto: '拍清楚底部兩行，選照後會傳送辨識。', optional: '拍清楚底部兩行，可傳送辨識或手填。'},
  'zh-Hans': {send: '发送识别', permission: '发送即确认已取得本人或监护人同意。', auto: '拍清楚底部两行，选照后会发送识别。', optional: '拍清楚底部两行，可发送识别或手填。'},
  en: {send: 'Send for scanning', permission: 'By sending, you confirm you have permission from the participant or guardian.', auto: 'Choosing a photo sends it for scanning. Keep the two bottom lines clear.', optional: 'Keep both bottom lines clear. Send the photo for scanning or type the details.'},
  ja: {send: '読み取り用に送信', permission: '送信により、本人または保護者の同意を得ていることを確認します。', auto: '下の2行を鮮明に撮影してください。写真を選ぶと読み取り用に送信します。', optional: '下の2行が鮮明な写真を送信して読み取るか、手入力してください。'},
  ko: {send: '인식용으로 전송', permission: '전송하면 본인 또는 보호자의 동의를 받았음을 확인합니다.', auto: '아래 두 줄이 선명하게 찍히도록 해 주세요. 사진을 선택하면 인식용으로 전송합니다.', optional: '아래 두 줄이 선명한 사진을 인식용으로 전송하거나 직접 입력하세요.'},
} satisfies Record<ProductLocale, {send: string; permission: string; auto: string; optional: string}>;
