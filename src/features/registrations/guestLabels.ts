export const guestLabels = {
  'zh-Hant': {
    title: '訪客信箱驗證',
    intro: '這是驗信演練，不會建立帳號、送出報名或保留名額。請只填寫測試資料。離開此頁後，輸入內容會清除。',
    unavailable: '這個活動未開放訪客驗信。年會僅限會員，請從會員中心進入。',
    failed: '暫時無法讀取驗信表單，稍後會自動重試。',
    required: '（必填）', number: '請填寫數字，整數最多 18 位，小數最多 8 位。', select: '未選擇',
    email: '測試信箱', hint: '只能使用以 .test 結尾的測試信箱，例如 visitor@example.test。',
    request: '索取驗證碼', sending: '處理中…', edit: '返回修改並重新驗信',
    instructions: '已提出驗信要求。請到測試信箱複製完整的 43 字元驗證碼，回到這裡貼上。若未收到，請等至少一分鐘再重新索取。',
    code: '驗證碼', verify: '驗證信箱', invalid: '驗證未通過，請檢查驗證碼或重新索取。',
    limited: '要求過於頻繁，請稍後再試。',
    retry: '無法確認結果。請核對輸入資料及活動是否仍有效，再試一次。',
    verified: '信箱已驗證，尚未報名。可查詢或撤銷這次驗證，兩者只能使用一次。',
    query: '查詢驗證結果', revoke: '撤銷驗證', until: '有效期限',
    confirmed: '已確認驗證結果，查詢憑證已使用。尚未報名。',
    revoked: '已撤銷驗證，尚未報名。', expired: '驗證已逾期，請重新索取驗證碼。',
    unknown: '無法確認操作結果，憑證可能已使用或過期。尚未報名。'
  },
  en: {
    title: 'Guest email verification',
    intro: 'Test data only. This rehearsal will not create an account, submit a registration or reserve a place. Leaving this page clears your answers.',
    unavailable: 'Guest verification is unavailable for this event. Annual meetings are for members only. Please use the member center.',
    failed: 'The verification form is temporarily unavailable. We will retry shortly.',
    required: ' (required)', number: 'Use up to 18 digits before the decimal point and 8 after.', select: 'No selection',
    email: 'Test email', hint: 'Use a test address ending in .test, such as visitor@example.test.',
    request: 'Request code', sending: 'Working…', edit: 'Edit and request a new code',
    instructions: 'Code requested. Paste the full 43-character code from your test inbox. If it does not arrive, wait at least a minute before requesting another.',
    code: 'Verification code', verify: 'Verify email', invalid: 'Verification failed. Check your code or request another.',
    limited: 'Too many requests. Please try again later.',
    retry: 'We could not confirm the result. Check your answers and the event availability before trying again.',
    verified: 'Email verified. You have not registered. You can either check or revoke this verification once.',
    query: 'Check verification', revoke: 'Revoke verification', until: 'Valid until',
    confirmed: 'Verification confirmed. The receipt has been used. You have not registered.',
    revoked: 'Verification revoked. You have not registered.', expired: 'Verification expired. Request a new code.',
    unknown: 'We could not confirm the result. The receipt may have been used or expired. You have not registered.'
  }
};
