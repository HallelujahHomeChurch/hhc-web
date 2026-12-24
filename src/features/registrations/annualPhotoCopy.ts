import type {Locale} from '@/i18n/locales';

export const photoCopy = {
  'zh-Hant': ['預覽護照照片','補照片','照片將保存於本次報名。','請提供護照照片','沿用已上傳照片','我確認是本次報名使用的同一本護照。','無法讀取護照照片','關閉','照片已選好','已附照片'],
  'zh-Hans': ['预览护照照片','补照片','照片将保存于本次报名。','请提供护照照片','沿用已上传照片','我确认是本次报名使用的同一本护照。','无法读取护照照片','关闭','已选择照片','已附照片'],
  en: ['Preview passport photo','Add photo','The photo will be saved with this registration.','Passport photo required','Use uploaded photo','I confirm this is the same passport used for this registration.','Unable to load passport photo','Close','Photo selected','Photo attached'],
  ja: ['パスポートの写真を確認','写真を追加','写真は今回の登録に保存します。','パスポートの写真が必要です','登録済みの写真を使用','今回の登録に使用した同じパスポートであることを確認します。','写真を読み込めません','閉じる','写真を選択しました','写真登録済み'],
  ko: ['여권 사진 미리 보기','사진 추가','사진은 이번 등록에 저장됩니다.','여권 사진이 필요합니다','업로드한 사진 사용','이번 등록에 사용한 동일한 여권임을 확인합니다.','여권 사진을 불러올 수 없습니다','닫기','사진을 선택했습니다','사진 첨부됨'],
} satisfies Record<Locale,string[]>;

