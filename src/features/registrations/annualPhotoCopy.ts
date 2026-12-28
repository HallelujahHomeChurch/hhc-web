import type {Locale} from '@/i18n/locales';

export const photoOriginCopy = {
  'zh-Hant': {
    local: '預覽剛選的照片',
    pending: '預覽本次報名已上傳的照片', pendingLabel: '本次報名',
    source: '預覽會員護照照片', sourceLabel: '會員中心', use: '使用這張',
  },
  'zh-Hans': {
    local: '预览刚选的照片',
    pending: '预览本次报名已上传的照片', pendingLabel: '本次报名',
    source: '预览会员护照照片', sourceLabel: '会员中心', use: '使用这张',
  },
  en: {
    local: 'Preview selected photo',
    pending: 'Preview photo uploaded for this registration', pendingLabel: 'This registration',
    source: 'Preview member passport photo', sourceLabel: 'Member profile', use: 'Use this photo',
  },
  ja: {
    local: '選択した写真を確認',
    pending: '今回の申込でアップロードした写真を確認', pendingLabel: '今回の申込',
    source: '会員情報のパスポート写真を確認', sourceLabel: '会員情報', use: 'この写真を使う',
  },
  ko: {
    local: '선택한 사진 미리 보기',
    pending: '이번 신청에 업로드한 사진 미리 보기', pendingLabel: '이번 신청',
    source: '회원 정보의 여권 사진 미리 보기', sourceLabel: '회원 정보', use: '이 사진 사용',
  },
} satisfies Record<Locale, Record<string, string>>;

export const photoCopy = {
  'zh-Hant': ['預覽護照照片','補照片','照片將保存於本次報名。','請提供護照照片','已選用會員護照照片','我確認是本次報名使用的同一本護照。','無法讀取護照照片','關閉','照片已選好','已選用本次報名照片'],
  'zh-Hans': ['预览护照照片','补照片','照片将保存于本次报名。','请提供护照照片','已选用会员护照照片','我确认是本次报名使用的同一本护照。','无法读取护照照片','关闭','已选择照片','已选用本次报名照片'],
  en: ['Preview passport photo','Add photo','The photo will be saved with this registration.','Passport photo required','Member passport photo selected','I confirm this is the same passport used for this registration.','Unable to load passport photo','Close','Photo selected','Registration photo selected'],
  ja: ['パスポートの写真を確認','写真を追加','写真は今回の登録に保存します。','パスポートの写真が必要です','会員情報のパスポート写真を選択済み','今回の登録に使用した同じパスポートであることを確認します。','写真を読み込めません','閉じる','写真を選択しました','今回の申込の写真を選択済み'],
  ko: ['여권 사진 미리 보기','사진 추가','사진은 이번 등록에 저장됩니다.','여권 사진이 필요합니다','회원 정보의 여권 사진 선택됨','이번 등록에 사용한 동일한 여권임을 확인합니다.','여권 사진을 불러올 수 없습니다','닫기','사진을 선택했습니다','이번 신청 사진 선택됨'],
} satisfies Record<Locale,string[]>;

export const memberPhotoCopy = {
  'zh-Hant': {
    title: '護照照片', required: '必填', choose: '選照片', replace: '換照', drop: '或將照片拖到這裡',
    format: 'JPG、PNG · 16 MiB 以內', one: '每位報名人只能選一張照片。',
    selected: '已選照片，送出時附上。', reused: '已選用會員照片，送出時附上。',
    preparing: '正在處理照片…', check: '請核對帶入的護照資料。', manual: '未能辨識，請手動填寫。',
    preview: '預覽', previewToUse: '預覽會員照片', use: '確認沿用',
    defer: '稍後補填', discard: '要清除尚未送出的護照文字資料嗎？',
    deferWithPhoto: '只清除護照文字，保留照片隨報名送出。可另行移除照片。確定繼續？',
    deferred: '護照資料與照片都可以後補。',
    familyDeferred: '家屬的護照資料和照片請一起後補。',
    familyPhotoHeld: '這張照片不會隨報名送出。改回「填寫」仍可使用，送出後請將資料和照片一起補齊。',
  },
  'zh-Hans': {
    title: '护照照片', required: '必填', choose: '选择照片', replace: '更换照片', drop: '或将照片拖到这里',
    format: 'JPEG 或 PNG，最多 16 MiB，自动转正与压缩。', one: '每位报名人只能选择一张照片。',
    selected: '已选照片，提交时附上。', reused: '已选用会员照片，提交时附上。',
    preparing: '正在处理照片…', check: '请核对自动填入的护照资料。', manual: '未能识别，请手动填写。',
    preview: '预览', previewToUse: '预览并沿用会员照片', use: '确认沿用',
    defer: '稍后补交', discard: '要清除尚未提交的护照文字资料吗？',
    deferWithPhoto: '只清除护照文字，保留照片随报名提交。可另行移除照片。确定继续？',
    deferred: '护照信息和照片都可以稍后补交。',
    familyDeferred: '家属的护照信息和照片请一起补交。',
    familyPhotoHeld: '这张照片不会随报名提交。改回“填写”仍可使用，提交后请将信息和照片一起补齐。',
  },
  en: {
    title: 'Passport photo', required: 'Required', choose: 'Choose photo', replace: 'Replace photo', drop: 'or drop a photo here',
    format: 'JPEG or PNG, up to 16 MiB. Photos are rotated and compressed automatically.', one: 'Choose one photo per person.',
    selected: 'Photo selected. It will be attached when you submit.', reused: 'Member photo selected. It will be attached when you submit.',
    preparing: 'Preparing photo…', check: 'Check the passport details filled in for you.', manual: 'Could not read the details. Enter them manually.',
    preview: 'Preview', previewToUse: 'Preview and use member photo', use: 'Confirm and use photo',
    defer: 'Enter passport details later', discard: 'Discard the unsent passport details?',
    deferWithPhoto: 'Clear the passport details and keep the photo for submission? You can remove the photo separately.',
    deferred: 'You can add both passport details and the photo later.',
    familyDeferred: 'Add your family member’s passport details and photo together later.',
    familyPhotoHeld: 'This photo will not be submitted. Switch back to enter details to use it now, or add both the photo and details after registration.',
  },
  ja: {
    title: 'パスポート写真', required: '必須', choose: '写真を選ぶ', replace: '写真を変更', drop: 'または写真をここにドラッグ',
    format: 'JPEG または PNG、最大 16 MiB。向きの補正と圧縮は自動です。', one: '申込者1人につき写真を1枚選んでください。',
    selected: '写真を選択しました。申込の送信時に添付されます。', reused: '会員情報の写真を選択しました。申込の送信時に添付されます。',
    preparing: '写真を処理中…', check: '読み取ったパスポート情報を確認してください。', manual: '読み取れませんでした。手入力してください。',
    preview: 'プレビュー', previewToUse: '会員情報の写真を確認して使用', use: '確認して使用',
    defer: 'パスポート情報を後で入力', discard: '未送信のパスポート情報を破棄しますか？',
    deferWithPhoto: '入力したパスポート情報だけを消去しますか？写真は申込時に送信されます。写真は別途削除できます。',
    deferred: 'パスポート情報と写真はどちらも後で提出できます。',
    familyDeferred: 'ご家族のパスポート情報と写真は後で一緒に提出してください。',
    familyPhotoHeld: 'この写真は送信されません。入力に戻ると使用できます。申込後は情報と写真を一緒に提出してください。',
  },
  ko: {
    title: '여권 사진', required: '필수', choose: '사진 선택', replace: '사진 교체', drop: '또는 사진을 여기로 끌어오세요',
    format: 'JPEG 또는 PNG, 최대 16 MiB. 사진 방향을 자동 보정하고 압축합니다.', one: '신청자마다 사진 한 장을 선택하세요.',
    selected: '사진을 선택했습니다. 제출할 때 첨부됩니다.', reused: '회원 사진을 선택했습니다. 제출할 때 첨부됩니다.',
    preparing: '사진 처리 중…', check: '자동 입력된 여권 정보를 확인하세요.', manual: '정보를 인식하지 못했습니다. 직접 입력하세요.',
    preview: '미리 보기', previewToUse: '회원 사진 미리 보고 사용', use: '확인 후 사용',
    defer: '여권 정보 나중에 입력', discard: '아직 제출하지 않은 여권 정보를 지울까요?',
    deferWithPhoto: '입력한 여권 정보만 지울까요? 사진은 신청할 때 함께 제출됩니다. 사진은 따로 삭제할 수 있습니다.',
    deferred: '여권 정보와 사진 모두 나중에 제출할 수 있습니다.',
    familyDeferred: '가족의 여권 정보와 사진은 나중에 함께 제출해 주세요.',
    familyPhotoHeld: '이 사진은 전송되지 않습니다. 입력으로 돌아가면 사용할 수 있습니다. 신청 후에는 여권 정보와 사진을 함께 제출해 주세요.',
  },
} satisfies Record<Locale, Record<string, string>>;

